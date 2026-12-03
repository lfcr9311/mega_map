import { Injectable, Logger } from '@nestjs/common'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

type LatLon = [number, number]

export type AreaOpenAip = {
  nome: string
  coords: LatLon[]
}

type Cache = {
  versao: number
  areas: Record<string, { area: AreaOpenAip | null; em: string }>
}

const API = 'https://api.core.openaip.net/api/airspaces'
const VERSAO = 1
const VALIDADE_NEGATIVA_MS = 7 * 86_400_000
const VALIDADE_MS = 30 * 86_400_000
const CONCORRENCIA = 4
const MAX_BUSCAS_POR_VEZ = 300

const TIPOS_ACEITOS = new Set([1, 2, 3, 8, 9, 17, 18])

export const normalizarDesignador = (valor: string) =>
  valor.toUpperCase().replace(/[^A-Z0-9]/g, '')

@Injectable()
export class OpenAipService {
  private readonly logger = new Logger(OpenAipService.name)
  private readonly caminho = join(
    resolve(process.env.NAV_DATA_DIR ?? 'data'),
    'build',
    'openaip',
    'areas.json',
  )
  private cache: Cache | null = null

  get configurado() {
    return !!process.env.OPENAIP_API_KEY
  }

  private fila = new Set<string>()
  private processando: Promise<void> | null = null

  async buscar(designadores: string[]): Promise<Map<string, AreaOpenAip>> {
    const resultado = new Map<string, AreaOpenAip>()
    if (!this.configurado) return resultado

    this.cache ??= (await this.lerCache()) ?? { versao: VERSAO, areas: {} }
    const agora = Date.now()

    for (const d of new Set(designadores.map(normalizarDesignador))) {
      const item = this.cache.areas[d]
      const validade = item?.area ? VALIDADE_MS : VALIDADE_NEGATIVA_MS
      if (item?.area) resultado.set(d, item.area)
      if (!item || agora - new Date(item.em).getTime() >= validade)
        this.fila.add(d)
    }

    if (this.fila.size && !this.processando) {
      this.processando = this.processarFila().finally(() => {
        this.processando = null
      })
    }

    return resultado
  }

  private async processarFila() {
    let consultados = 0
    let achados = 0
    let falhas = 0

    while (this.fila.size && consultados < MAX_BUSCAS_POR_VEZ) {
      const lote = [...this.fila].slice(0, CONCORRENCIA)
      for (const d of lote) this.fila.delete(d)
      await Promise.all(
        lote.map(async (d) => {
          try {
            const area = await this.consultar(d)
            this.cache!.areas[d] = { area, em: new Date().toISOString() }
            if (area) achados++
          } catch {
            falhas++
          }
        }),
      )
      consultados += lote.length
    }

    this.fila.clear()
    await this.gravarCache()
    this.logger.log(
      `OpenAIP: ${consultados} designadores consultados em segundo plano, ${achados} achados${falhas ? `, ${falhas} falhas` : ''}`,
    )
  }

  private async consultar(designador: string): Promise<AreaOpenAip | null> {
    const m = designador.match(/^([A-Z]+)(\d.*)$/)
    const buscas = m
      ? [`${m[1]}-${m[2]}`, designador, `${m[1]} ${m[2]}`]
      : [designador]

    for (const termo of buscas) {
      const url = `${API}?search=${encodeURIComponent(termo)}&limit=20`
      const resposta = await fetch(url, {
        headers: { 'x-openaip-api-key': process.env.OPENAIP_API_KEY! },
        signal: AbortSignal.timeout(20_000),
      })
      if (!resposta.ok) throw new Error(`OpenAIP HTTP ${resposta.status}`)
      const corpo = (await resposta.json()) as {
        items?: {
          name?: string
          type?: number
          geometry?: { type?: string; coordinates?: number[][][] }
        }[]
      }

      for (const item of corpo.items ?? []) {
        const nome = String(item.name ?? '')
        const primeiro = normalizarDesignador(nome.split(/\s+/)[0] ?? '')
        const doisPrimeiros = normalizarDesignador(
          nome.split(/\s+/).slice(0, 2).join(''),
        )
        if (primeiro !== designador && doisPrimeiros !== designador) continue
        if (!TIPOS_ACEITOS.has(Number(item.type))) continue
        if (item.geometry?.type !== 'Polygon') continue
        const anel = item.geometry.coordinates?.[0] ?? []
        const coords = anel
          .map(([lon, lat]) => [lat, lon] as LatLon)
          .filter(([lat, lon]) => Number.isFinite(lat) && Number.isFinite(lon))
        if (coords.length >= 4) return { nome, coords }
      }
    }
    return null
  }

  private async lerCache(): Promise<Cache | null> {
    try {
      const cache = JSON.parse(await readFile(this.caminho, 'utf8')) as Cache
      return cache.versao === VERSAO ? cache : null
    } catch {
      return null
    }
  }

  private async gravarCache() {
    try {
      await mkdir(dirname(this.caminho), { recursive: true })
      await writeFile(`${this.caminho}.tmp`, JSON.stringify(this.cache))
      await rename(`${this.caminho}.tmp`, this.caminho)
    } catch (error) {
      this.logger.warn(
        `Não foi possível gravar o cache do OpenAIP: ${String(error)}`,
      )
    }
  }
}
