import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common'
import { createTransport, type Transporter } from 'nodemailer'
import type {
  AreaNotamApiModel,
  RotaRplModel,
} from '../models/notams/aisweb-response.model'
import type { AreaNotamCsv, RotaAnalisada } from '../impacto/types'
import {
  analisar,
  preparar,
  type AreaEntrada,
  type RotaEntrada,
} from '../impacto/utils/impactEngine'
import { hasCircleGeometry, limitesFt } from '../impacto/utils/notam'
import { atividadeDoNotam } from '../impacto/utils/notamSchedule'
import { ocorrencias, type Intervalo } from '../impacto/utils/time'
import { PrismaService } from '../prisma/prisma.service'
import { NotamsService } from './notam.service'

const chaveRota = (r: RotaRplModel) =>
  `${r.ident}|${r.origem}|${r.destino}|${r.eobt}|${r.tipo_anv}|${r.linha_original}`
const chaveNotam = (a: AreaNotamApiModel) =>
  `NOTAM|${a.numero_notam || a.nome}|${a.fir_match}|${a.geometry_type}|${a.source_id || ''}`

type Aviso = {
  rota: RotaRplModel
  decolagem: number
  notam: AreaNotamApiModel
  chave: string
}

export type StatusAlertas = {
  teams: boolean
  email: boolean
  horas: number
  intervalo_min: number
  ultima_verificacao: string | null
  ultimo_envio: string | null
  ultimo_erro: string | null
}

const dataHora = (ms: number) => {
  const d = new Date(ms)
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')} ${d.toISOString().slice(11, 16)}Z`
}

@Injectable()
export class AlertaService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AlertaService.name)
  private timers: NodeJS.Timeout[] = []
  private rodando = false
  private status: Omit<
    StatusAlertas,
    'teams' | 'email' | 'horas' | 'intervalo_min'
  > = {
    ultima_verificacao: null,
    ultimo_envio: null,
    ultimo_erro: null,
  }

  constructor(
    private readonly prisma: PrismaService,
    private readonly notams: NotamsService,
  ) {}

  private get teamsUrl() {
    return process.env.ALERTA_TEAMS_WEBHOOK?.trim() || ''
  }

  private get emailPara() {
    return (process.env.ALERTA_EMAIL_PARA ?? '')
      .split(',')
      .map((e) => e.trim())
      .filter(Boolean)
  }

  private get emailConfigurado() {
    return this.emailPara.length > 0 && !!process.env.SMTP_HOST
  }

  private get horas() {
    const h = Number(process.env.ALERTA_HORAS ?? 12)
    return Number.isFinite(h) && h > 0 ? h : 12
  }

  private get intervaloMin() {
    const m = Number(process.env.ALERTA_INTERVALO_MIN ?? 10)
    return Number.isFinite(m) && m >= 1 ? m : 10
  }

  get configurado() {
    return !!this.teamsUrl || this.emailConfigurado
  }

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return
    if (!this.configurado) {
      this.logger.log(
        'Alertas desligados: configure ALERTA_TEAMS_WEBHOOK ou ALERTA_EMAIL_PARA + SMTP_*',
      )
      return
    }
    this.timers.push(
      setTimeout(() => void this.verificar(), 90_000),
      setInterval(() => void this.verificar(), this.intervaloMin * 60_000),
    )
  }

  onModuleDestroy() {
    for (const t of this.timers) clearTimeout(t)
  }

  getStatus(): StatusAlertas {
    return {
      teams: !!this.teamsUrl,
      email: this.emailConfigurado,
      horas: this.horas,
      intervalo_min: this.intervaloMin,
      ...this.status,
    }
  }

  async verificar(): Promise<{ novos: number; enviados: boolean }> {
    if (this.rodando) return { novos: 0, enviados: false }
    this.rodando = true

    try {
      const avisos = await this.calcularImpactos()
      const chaves = avisos.map((a) => a.chave)
      const jaAvisadas = new Set(
        (
          await this.prisma.alertaEnviado.findMany({
            where: { chave: { in: chaves } },
            select: { chave: true },
          })
        ).map((r) => r.chave),
      )
      const novos = avisos.filter((a) => !jaAvisadas.has(a.chave))

      const primeiraVez = (await this.prisma.alertaEnviado.count()) === 0
      let enviados = false

      if (novos.length && !primeiraVez && this.configurado) {
        await this.enviar(novos)
        enviados = true
        this.status.ultimo_envio = new Date().toISOString()
      }

      if (novos.length) {
        await this.prisma.alertaEnviado.createMany({
          data: novos.map((a) => ({ chave: a.chave })),
          skipDuplicates: true,
        })
      }

      await this.prisma.alertaEnviado.deleteMany({
        where: { enviadoEm: { lt: new Date(Date.now() - 3 * 86_400_000) } },
      })

      this.status.ultima_verificacao = new Date().toISOString()
      this.status.ultimo_erro = null
      this.logger.log(
        `Alertas: ${avisos.length} impactos nas próximas ${this.horas} h, ${novos.length} novos${primeiraVez ? ' (primeira execução: só registrados)' : ''}`,
      )
      return { novos: novos.length, enviados }
    } catch (error) {
      this.status.ultimo_erro = String(error)
      this.logger.error(`Falha ao verificar alertas: ${String(error)}`)
      return { novos: 0, enviados: false }
    } finally {
      this.rodando = false
    }
  }

  async enviarTeste(): Promise<void> {
    const texto = 'Teste do Mega Map: os alertas de NOTAM chegam neste canal.'
    await Promise.all([
      this.teamsUrl ? this.postarTeams('Mega Map: teste', [texto]) : null,
      this.emailConfigurado
        ? this.mandarEmail(
            'Mega Map: teste de alerta',
            texto,
            `<p>${texto}</p>`,
          )
        : null,
    ])
  }

  async simular(
    inicio: number,
  ): Promise<{ voos: number; notams: number; pares: number }> {
    const avisos = await this.calcularImpactos(inicio)
    return {
      voos: new Set(avisos.map((a) => chaveRota(a.rota))).size,
      notams: new Set(avisos.map((a) => a.notam.numero_notam)).size,
      pares: avisos.length,
    }
  }

  private async calcularImpactos(inicio = Date.now()): Promise<Aviso[]> {
    const [grupos, rotas] = await Promise.all([
      this.notams.getAreasNotamAgrupadas(true),
      this.notams.importRpl(process.env.ALERTA_FONTE_NAV ?? 'fms'),
    ])
    const areas = Object.values(grupos).flat()
    const porChave = new Map(areas.map((a) => [chaveNotam(a), a]))

    const entradasAreas: AreaEntrada[] = areas.map((area) => {
      const notam = area as unknown as AreaNotamCsv
      return {
        chave: chaveNotam(area),
        tipo: 'NOTAM',
        geometria: hasCircleGeometry(notam)
          ? { tipo: 'circulo', centro: notam.center, raio_m: notam.radius_m }
          : { tipo: 'poligono', aneis: [notam.coords_latlon] },
        limites: limitesFt(notam.f, notam.g),
        atividade: atividadeDoNotam(notam),
      }
    })

    const entradasRotas: RotaEntrada[] = rotas.map((rota) => ({
      chave: chaveRota(rota),
      coords: rota.coords_latlon,
      nivel_ft: rota.nivel_ft ?? null,
      eobt: rota.eobt,
      eet: rota.eet,
      duracao_min: rota.duracao_min,
      periodo: rota.periodo as RotaAnalisada['periodo'],
    }))

    const janela: Intervalo = [inicio, inicio + this.horas * 3_600_000]
    const resultado = analisar(preparar(entradasRotas, entradasAreas), janela)

    const avisos: Aviso[] = []
    for (const rota of rotas) {
      const r = resultado.rotas[chaveRota(rota)]
      if (!r?.ativa || !r.notams.length) continue
      const [primeira] = ocorrencias(rota as unknown as RotaAnalisada, janela)
      const decolagem =
        primeira && Number.isFinite(primeira[0]) ? primeira[0] : janela[0]
      const dia = new Date(decolagem).toISOString().slice(0, 10)
      for (const chave of r.notams) {
        const notam = porChave.get(chave)
        if (!notam) continue
        avisos.push({
          rota,
          decolagem,
          notam,
          chave: `${chave}|${chaveRota(rota)}|${dia}`,
        })
      }
    }

    return avisos.sort((a, b) => a.decolagem - b.decolagem)
  }

  private async enviar(avisos: Aviso[]) {
    const porNotam = new Map<string, Aviso[]>()
    for (const a of avisos) {
      const lista = porNotam.get(a.notam.numero_notam) ?? []
      lista.push(a)
      porNotam.set(a.notam.numero_notam, lista)
    }

    const voos = new Set(avisos.map((a) => chaveRota(a.rota))).size
    const titulo = `Mega Map: ${porNotam.size} NOTAM(s) novo(s) impactando ${voos} voo(s) nas próximas ${this.horas} h`

    const blocos = [...porNotam.entries()].map(([numero, lista]) => {
      const n = lista[0].notam
      const linhaVoos = lista
        .slice(0, 15)
        .map(
          (a) =>
            `${a.rota.ident} ${a.rota.origem}→${a.rota.destino} ${dataHora(a.decolagem)}`,
        )
        .join(' · ')
      const resto = lista.length > 15 ? ` (+${lista.length - 15})` : ''
      return `${numero} (FIR ${n.fir_match}, ${n.f || '?'} a ${n.g || '?'}): ${linhaVoos}${resto}\n${(n.texto_notam || '').replace(/\s+/g, ' ').slice(0, 300)}`
    })

    const html = `<h3>${titulo}</h3>${blocos
      .map(
        (b) =>
          `<p>${b
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/\n/g, '<br>')}</p>`,
      )
      .join('')}`

    await Promise.all([
      this.teamsUrl ? this.postarTeams(titulo, blocos) : null,
      this.emailConfigurado
        ? this.mandarEmail(titulo, `${titulo}\n\n${blocos.join('\n\n')}`, html)
        : null,
    ])
  }

  private async postarTeams(titulo: string, blocos: string[]) {
    const corpo = {
      type: 'message',
      attachments: [
        {
          contentType: 'application/vnd.microsoft.card.adaptive',
          content: {
            $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
            type: 'AdaptiveCard',
            version: '1.4',
            body: [
              { type: 'TextBlock', text: titulo, weight: 'Bolder', wrap: true },
              ...blocos.slice(0, 20).map((b) => ({
                type: 'TextBlock',
                text: b.replace(/\n/g, '\n\n'),
                wrap: true,
                spacing: 'Medium',
              })),
            ],
          },
        },
      ],
    }

    const resposta = await fetch(this.teamsUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(20_000),
    })
    if (!resposta.ok) {
      throw new Error(`Teams respondeu HTTP ${resposta.status}`)
    }
  }

  private transporte: Transporter | null = null

  private async mandarEmail(assunto: string, texto: string, html: string) {
    this.transporte ??= createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT ?? 587),
      secure: Number(process.env.SMTP_PORT ?? 587) === 465,
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        : undefined,
    })
    await this.transporte.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: this.emailPara,
      subject: assunto,
      text: texto,
      html,
    })
  }
}
