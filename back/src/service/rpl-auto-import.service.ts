import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common'
import { createHash } from 'node:crypto'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { PrismaService } from '../prisma/prisma.service'
import { RplImportService } from './rpl-import.service'

export type StatusRplAuto = {
  pasta: string | null
  url: boolean
  intervalo_min: number
  ultima_verificacao: string | null
  ultima_importacao: { arquivo: string; voos: number; em: string } | null
  ultimo_erro: string | null
}

@Injectable()
export class RplAutoImportService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RplAutoImportService.name)
  private timers: NodeJS.Timeout[] = []
  private rodando = false
  private ultimaVerificacao: string | null = null
  private ultimoErro: string | null = null

  constructor(
    private readonly prisma: PrismaService,
    private readonly importador: RplImportService,
  ) {}

  private get pasta() {
    return process.env.RPL_AUTO_PASTA?.trim() || null
  }

  private get url() {
    return process.env.RPL_AUTO_URL?.trim() || null
  }

  private get intervaloMin() {
    const m = Number(process.env.RPL_AUTO_INTERVALO_MIN ?? 15)
    return Number.isFinite(m) && m >= 1 ? m : 15
  }

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return
    if (!this.pasta && !this.url) {
      this.logger.log(
        'Importação automática do RPL desligada: configure RPL_AUTO_PASTA ou RPL_AUTO_URL',
      )
      return
    }
    this.timers.push(
      setTimeout(() => void this.verificar(), 30_000),
      setInterval(() => void this.verificar(), this.intervaloMin * 60_000),
    )
  }

  onModuleDestroy() {
    for (const t of this.timers) clearTimeout(t)
  }

  async getStatus(): Promise<StatusRplAuto> {
    const ultima = await this.prisma.rplImportControl.findFirst({
      orderBy: { importedAt: 'desc' },
    })
    return {
      pasta: this.pasta,
      url: !!this.url,
      intervalo_min: this.intervaloMin,
      ultima_verificacao: this.ultimaVerificacao,
      ultima_importacao: ultima
        ? {
            arquivo: ultima.filename ?? '',
            voos: ultima.totalFlights,
            em: ultima.importedAt.toISOString(),
          }
        : null,
      ultimo_erro: this.ultimoErro,
    }
  }

  async verificar(): Promise<{ importado: string | null }> {
    if (this.rodando) return { importado: null }
    this.rodando = true
    try {
      const candidato = (await this.daPasta()) ?? (await this.daUrl())
      this.ultimaVerificacao = new Date().toISOString()
      this.ultimoErro = null
      if (!candidato) return { importado: null }

      const ultima = await this.prisma.rplImportControl.findFirst({
        orderBy: { importedAt: 'desc' },
      })
      if (ultima?.filename === candidato.nome) return { importado: null }

      const resultado = await this.importador.importXlsx(
        candidato.conteudo,
        candidato.nome,
      )
      this.logger.log(
        `RPL importado automaticamente: ${candidato.nome} (${resultado.imported} voos)`,
      )
      return { importado: candidato.nome }
    } catch (error) {
      this.ultimoErro = String(error)
      this.logger.error(
        `Falha na importação automática do RPL: ${String(error)}`,
      )
      return { importado: null }
    } finally {
      this.rodando = false
    }
  }

  private async daPasta(): Promise<{ nome: string; conteudo: Buffer } | null> {
    if (!this.pasta) return null
    const arquivos = (await readdir(this.pasta)).filter(
      (f) => /\.(xlsx|xls|csv|txt)$/i.test(f) && !f.startsWith('~$'),
    )
    let maisNovo: { arquivo: string; mtime: number } | null = null
    for (const arquivo of arquivos) {
      const { mtimeMs } = await stat(join(this.pasta, arquivo))
      if (!maisNovo || mtimeMs > maisNovo.mtime)
        maisNovo = { arquivo, mtime: mtimeMs }
    }
    if (!maisNovo) return null
    return {
      nome: `${maisNovo.arquivo} (auto ${new Date(maisNovo.mtime).toISOString().slice(0, 16)}Z)`,
      conteudo: await readFile(join(this.pasta, maisNovo.arquivo)),
    }
  }

  private async daUrl(): Promise<{ nome: string; conteudo: Buffer } | null> {
    if (!this.url) return null
    const resposta = await fetch(this.url, {
      signal: AbortSignal.timeout(120_000),
    })
    if (!resposta.ok)
      throw new Error(`RPL_AUTO_URL respondeu HTTP ${resposta.status}`)
    const conteudo = Buffer.from(await resposta.arrayBuffer())
    const hash = createHash('sha256')
      .update(conteudo)
      .digest('hex')
      .slice(0, 12)
    return { nome: `url ${hash}`, conteudo }
  }
}
