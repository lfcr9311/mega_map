import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common'
import { AreaNotamApiModel } from '../models/notams/aisweb-response.model'
import { PrismaService } from '../prisma/prisma.service'
import { NotamsService } from './notam.service'

const INTERVALO_MS = 30 * 60_000
const PRIMEIRA_GRAVACAO_MS = 60_000
const FORA_DA_LISTA_MS = 2 * INTERVALO_MS
const MAX_DIAS_CONSULTA = 31

@Injectable()
export class NotamHistoryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotamHistoryService.name)
  private timers: NodeJS.Timeout[] = []

  constructor(
    private readonly prisma: PrismaService,
    private readonly notams: NotamsService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return
    this.timers.push(
      setTimeout(() => void this.registrar(), PRIMEIRA_GRAVACAO_MS),
      setInterval(() => void this.registrar(), INTERVALO_MS),
    )
  }

  onModuleDestroy() {
    for (const t of this.timers) clearTimeout(t)
  }

  async registrar(): Promise<number> {
    try {
      const areas = Object.values(
        await this.notams.getAreasNotamAgrupadas(true),
      ).flat()
      const porChave = new Map(areas.map((a) => [this.chave(a), a]))
      const chaves = [...porChave.keys()]

      const existentes = new Set(
        (
          await this.prisma.notamHistory.findMany({
            where: { chave: { in: chaves } },
            select: { chave: true },
          })
        ).map((r) => r.chave),
      )

      const novas = chaves.filter((c) => !existentes.has(c))
      if (novas.length) {
        await this.prisma.notamHistory.createMany({
          data: novas.map((chave) => {
            const area = porChave.get(chave)!
            const { lido: _lido, ...dados } = area
            return {
              chave,
              numeroNotam: area.numero_notam,
              fir: area.fir_match,
              fonte: area.fonte ?? 'AISWEB',
              dados: dados as object,
              validoDe: this.data(area.valid_from),
              validoAte: this.data(area.valid_to),
            }
          }),
          skipDuplicates: true,
        })
      }

      if (existentes.size) {
        await this.prisma.notamHistory.updateMany({
          where: { chave: { in: [...existentes] } },
          data: { ultimoVisto: new Date() },
        })
      }

      this.logger.log(
        `Histórico de NOTAMs: ${novas.length} novos, ${existentes.size} vistos de novo`,
      )
      return novas.length
    } catch (error) {
      this.logger.error(
        `Falha ao gravar o histórico de NOTAMs: ${String(error)}`,
      )
      return 0
    }
  }

  async consultar(
    de: string,
    ate: string,
  ): Promise<Record<string, AreaNotamApiModel[]>> {
    const inicio = new Date(`${de}T00:00:00Z`)
    const fim = new Date(`${ate}T23:59:59Z`)
    if (
      Number.isNaN(inicio.getTime()) ||
      Number.isNaN(fim.getTime()) ||
      fim < inicio
    ) {
      throw new BadRequestException('Use de=AAAA-MM-DD e ate=AAAA-MM-DD.')
    }
    if (fim.getTime() - inicio.getTime() > MAX_DIAS_CONSULTA * 86_400_000) {
      throw new BadRequestException(
        `Período máximo: ${MAX_DIAS_CONSULTA} dias.`,
      )
    }

    const rows = await this.prisma.notamHistory.findMany({
      where: {
        ultimoVisto: { lt: new Date(Date.now() - FORA_DA_LISTA_MS) },
        AND: [
          { OR: [{ validoDe: null }, { validoDe: { lte: fim } }] },
          { OR: [{ validoAte: null }, { validoAte: { gte: inicio } }] },
        ],
      },
      orderBy: { primeiroVisto: 'asc' },
    })

    const grupos: Record<string, AreaNotamApiModel[]> = {}
    for (const row of rows) {
      const area = {
        ...(row.dados as unknown as AreaNotamApiModel),
        historico: true,
        visto_ate: row.ultimoVisto.toISOString(),
      }
      ;(grupos[row.fir] ??= []).push(area)
    }
    return grupos
  }

  private chave(area: AreaNotamApiModel): string {
    return `${area.fir_match}|${area.numero_notam}|${area.source_id ?? ''}`
  }

  private data(valor?: string | null): Date | null {
    const m = String(valor ?? '').match(/^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/)
    if (!m) return null
    return new Date(Date.UTC(2000 + +m[1], +m[2] - 1, +m[3], +m[4], +m[5]))
  }
}
