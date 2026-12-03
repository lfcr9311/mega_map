import { Injectable, Logger } from '@nestjs/common'
import { readFile, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'

export type FirInfoItem = {
  titulo: string
  texto: string
  destaque?: boolean
}

export type FirInfo = {
  ident: string
  nome?: string
  pais?: string
  fonte?: string
  atualizado_em?: string
  itens: FirInfoItem[]
}

type FirInfoFile = { firs?: unknown }

@Injectable()
export class FirInfoService {
  private readonly logger = new Logger(FirInfoService.name)

  private readonly path = join(
    resolve(process.env.NAV_DATA_DIR ?? 'data'),
    'fir-info.json',
  )

  private cache: { mtimeMs: number; porIdent: Map<string, FirInfo> } | null =
    null

  async findAll(): Promise<FirInfo[]> {
    return [...(await this.load()).values()]
  }

  async byIdent(): Promise<Map<string, FirInfo>> {
    return this.load()
  }

  private async load(): Promise<Map<string, FirInfo>> {
    let mtimeMs: number

    try {
      mtimeMs = (await stat(this.path)).mtimeMs
    } catch {
      return new Map()
    }

    if (this.cache?.mtimeMs === mtimeMs) return this.cache.porIdent

    try {
      const parsed = JSON.parse(
        await readFile(this.path, 'utf8'),
      ) as FirInfoFile
      const porIdent = new Map<string, FirInfo>()

      for (const raw of Array.isArray(parsed.firs) ? parsed.firs : []) {
        const info = this.normalize(raw)
        if (info) porIdent.set(info.ident, info)
      }

      this.cache = { mtimeMs, porIdent }
      this.logger.log(`Informações de FIR carregadas: ${porIdent.size}`)
      return porIdent
    } catch (error) {
      this.logger.error(`fir-info.json inválido: ${String(error)}`)
      return this.cache?.porIdent ?? new Map()
    }
  }

  private normalize(raw: unknown): FirInfo | null {
    if (!raw || typeof raw !== 'object') return null

    const item = raw as Record<string, unknown>
    const ident = this.text(item.ident).toUpperCase()
    if (!/^[A-Z0-9]{3,8}$/.test(ident)) return null

    const itens = (Array.isArray(item.itens) ? item.itens : [])
      .map((entrada) => {
        const e = (entrada ?? {}) as Record<string, unknown>
        return {
          titulo: this.text(e.titulo),
          texto: this.text(e.texto),
          destaque: e.destaque === true,
        }
      })
      .filter((e) => e.titulo || e.texto)

    return {
      ident,
      nome: this.text(item.nome) || undefined,
      pais: this.text(item.pais) || undefined,
      fonte: this.text(item.fonte) || undefined,
      atualizado_em: this.text(item.atualizado_em) || undefined,
      itens,
    }
  }

  private text(value: unknown): string {
    return typeof value === 'string' ? value.trim() : ''
  }
}
