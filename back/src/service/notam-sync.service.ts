import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common'
import { AiswebItemModel } from '../models/notams/aisweb-response.model'
import { PrismaService } from '../prisma/prisma.service'
import { FaaNotamService } from './faa-notam.service'
import { NotamsService } from './notam.service'

type Fonte = 'AISWEB' | 'FAA'

const LOTE = 2000
const MIN_MS = 60_000
const HORA_MS = 3_600_000
const DIA_MS = 86_400_000

const numero = (valor: string | undefined, padrao: number, minimo = 1) => {
  const n = Number(valor)
  return Number.isFinite(n) && n >= minimo ? n : padrao
}

function dataNotam(valor?: string | null): Date | null {
  const m = String(valor ?? '').match(/^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/)
  if (!m) return null
  return new Date(Date.UTC(2000 + +m[1], +m[2] - 1, +m[3], +m[4], +m[5]))
}

export type StatusSync = {
  fonte: Fonte
  ativa: boolean
  ultima_completa: string | null
  ultima_parcial: string | null
  ultimo_erro: string | null
  notams: number
}

@Injectable()
export class NotamSyncService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotamSyncService.name)
  private timers: NodeJS.Timeout[] = []
  private rodando: Promise<void> | null = null

  constructor(
    private readonly prisma: PrismaService,
    private readonly notams: NotamsService,
    private readonly faa: FaaNotamService,
  ) {}

  private get intervaloMs() {
    return numero(process.env.NOTAM_SYNC_MIN, 5) * MIN_MS
  }

  private get completaMs() {
    return numero(process.env.NOTAM_SYNC_COMPLETA_H, 6) * HORA_MS
  }

  private ativa(fonte: Fonte) {
    const chave = fonte === 'FAA' ? 'FAA_ATIVO' : 'AISWEB_ATIVO'
    return process.env[chave]?.trim().toLowerCase() !== 'false'
  }

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return
    this.timers.push(
      setTimeout(() => void this.sincronizar(), 5_000),
      setInterval(() => void this.sincronizar(), this.intervaloMs),
      setInterval(() => void this.limpar(), DIA_MS),
    )
  }

  onModuleDestroy() {
    for (const t of this.timers) clearTimeout(t)
  }

  sincronizar(forcarCompleta = false): Promise<void> {
    this.rodando ??= this.executar(forcarCompleta).finally(() => {
      this.rodando = null
    })
    return this.rodando
  }

  private async executar(forcarCompleta: boolean) {
    for (const fonte of ['AISWEB', 'FAA'] as Fonte[]) {
      if (!this.ativa(fonte)) continue
      try {
        await this.sincronizarFonte(fonte, forcarCompleta)
      } catch (error) {
        this.logger.error(`Sincronização ${fonte} falhou: ${String(error)}`)
        await this.registrar(fonte, { ultimoErro: String(error) })
      }
    }
  }

  private async sincronizarFonte(fonte: Fonte, forcarCompleta: boolean) {
    const estado = await this.prisma.notamSync.findUnique({ where: { fonte } })
    const completa =
      forcarCompleta ||
      fonte === 'FAA' ||
      !estado?.ultimaCompleta ||
      Date.now() - estado.ultimaCompleta.getTime() > this.completaMs

    const inicio = new Date()
    let itens: AiswebItemModel[]
    let semFalha: boolean

    if (fonte === 'AISWEB') {
      const falhasAntes = this.notams.aiswebFailures
      const minutos = completa
        ? undefined
        : Math.ceil((this.intervaloMs * 3) / MIN_MS)
      itens = (
        await this.notams.fetchRemoteNotamsFromAllTargetFirs(minutos)
      ).map((item) => ({ ...item, fonte: 'AISWEB' as const }))
      semFalha = this.notams.aiswebFailures === falhasAntes
    } else {
      itens = await this.faa.findAll()
      semFalha = itens.length > 0
    }

    const { novos, vistos } = await this.gravar(fonte, itens, inicio)
    let removidos = 0
    if (completa && semFalha) {
      removidos = (
        await this.prisma.notam.updateMany({
          where: { fonte, removido: false, vistoEm: { lt: inicio } },
          data: { removido: true },
        })
      ).count
    }

    if (novos || removidos) this.notams.invalidarCacheNotams()

    await this.registrar(fonte, {
      ...(completa ? { ultimaCompleta: inicio } : { ultimaParcial: inicio }),
      ultimoErro: semFalha
        ? null
        : 'alguma consulta falhou: nada foi marcado como removido',
    })

    this.logger.log(
      `NOTAMs ${fonte} (${completa ? 'completa' : 'parcial'}): ${itens.length} recebidos, ${novos} novos, ${vistos} já conhecidos, ${removidos} removidos em ${Date.now() - inicio.getTime()} ms`,
    )
  }

  private async gravar(
    fonte: Fonte,
    itens: AiswebItemModel[],
    agora: Date,
  ): Promise<{ novos: number; vistos: number }> {
    const porId = new Map<string, AiswebItemModel>()
    for (const item of itens) {
      const id = String(item.id ?? '').trim()
      if (id && !porId.has(id)) porId.set(id, item)
    }
    const ids = [...porId.keys()]
    let novos = 0

    for (let i = 0; i < ids.length; i += LOTE) {
      const lote = ids.slice(i, i + LOTE)
      const existentes = new Set(
        (
          await this.prisma.notam.findMany({
            where: { id: { in: lote } },
            select: { id: true },
          })
        ).map((r) => r.id),
      )

      const criar = lote
        .filter((id) => !existentes.has(id))
        .map((id) => {
          const item = porId.get(id)!
          const { _geometria: _g, ...limpo } = item
          return {
            id,
            fonte,
            numero: String(item.n ?? item.number ?? '')
              .trim()
              .toUpperCase(),
            fir: String(item.fir ?? '')
              .trim()
              .toUpperCase(),
            item: limpo as object,
            geometria: this.notams.calcularGeometria(item) as object,
            validoDe: dataNotam(item.b),
            validoAte: dataNotam(item.c),
            recebidoEm: agora,
            vistoEm: agora,
          }
        })

      if (criar.length) {
        await this.prisma.notam.createMany({
          data: criar,
          skipDuplicates: true,
        })
        novos += criar.length
      }
      if (existentes.size) {
        await this.prisma.notam.updateMany({
          where: { id: { in: [...existentes] } },
          data: { vistoEm: agora, removido: false },
        })
      }
    }

    return { novos, vistos: ids.length - novos }
  }

  async limpar() {
    const dias = numero(process.env.NOTAM_GUARDAR_DIAS, 90)
    const { count } = await this.prisma.notam.deleteMany({
      where: { validoAte: { lt: new Date(Date.now() - dias * DIA_MS) } },
    })
    if (count)
      this.logger.log(
        `NOTAMs vencidos há mais de ${dias} dias apagados: ${count}`,
      )
  }

  async status(): Promise<StatusSync[]> {
    const estados = await this.prisma.notamSync.findMany()
    const contagem = await this.prisma.notam.groupBy({
      by: ['fonte'],
      where: { removido: false },
      _count: { _all: true },
    })
    return (['AISWEB', 'FAA'] as Fonte[]).map((fonte) => {
      const e = estados.find((x) => x.fonte === fonte)
      return {
        fonte,
        ativa: this.ativa(fonte),
        ultima_completa: e?.ultimaCompleta?.toISOString() ?? null,
        ultima_parcial: e?.ultimaParcial?.toISOString() ?? null,
        ultimo_erro: e?.ultimoErro ?? null,
        notams: contagem.find((c) => c.fonte === fonte)?._count._all ?? 0,
      }
    })
  }

  private async registrar(
    fonte: Fonte,
    dados: {
      ultimaCompleta?: Date
      ultimaParcial?: Date
      ultimoErro?: string | null
    },
  ) {
    await this.prisma.notamSync.upsert({
      where: { fonte },
      create: { fonte, ...dados },
      update: dados,
    })
  }
}
