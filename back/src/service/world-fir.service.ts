import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { LatLon, WorldFirModel } from '../models/notams/fir.model'

const RELEASE_URL =
  'https://github.com/vatsimnetwork/vatspy-data-project/releases/latest/download'
const REQUEST_TIMEOUT_MS = 60_000
const DEFAULT_CACHE_HOURS = 168

const BRAZIL_PREFIX = 'SB'

const CACHE_VERSION = 2

type BoundaryFeature = {
  properties?: { id?: string; label_lat?: string; label_lon?: string }
  geometry?: { type?: string; coordinates?: unknown }
}

type FirCache = {
  version?: number
  fetchedAt: string
  firs: WorldFirModel[]
}

@Injectable()
export class WorldFirService {
  private readonly logger = new Logger(WorldFirService.name)

  private readonly cachePath = join(
    resolve(process.env.NAV_DATA_DIR ?? 'data'),
    'build',
    'vatspy',
    'firs.json',
  )

  private cache: FirCache | null = null
  private loading: Promise<WorldFirModel[]> | null = null

  async findAll(): Promise<WorldFirModel[]> {
    return (await this.loadAll()).filter((fir) => !this.isBrazil(fir.id))
  }

  async findBrazil(): Promise<WorldFirModel[]> {
    return (await this.loadAll()).filter((fir) => this.isBrazil(fir.id))
  }

  private isBrazil(id: string): boolean {
    return id.startsWith(BRAZIL_PREFIX)
  }

  private async loadAll(): Promise<WorldFirModel[]> {
    this.cache ??= await this.readCache()

    if (this.cache && this.isFresh(this.cache) && this.cache.version === CACHE_VERSION) {
      return this.cache.firs
    }

    this.loading ??= this.refresh().finally(() => {
      this.loading = null
    })

    return this.loading
  }

  private async refresh(): Promise<WorldFirModel[]> {
    try {
      const [boundaries, dat] = await Promise.all([
        this.download('Boundaries.geojson'),
        this.download('VATSpy.dat'),
      ])
      const firs = this.parse(boundaries, dat)

      if (firs.length === 0) {
        throw new Error('nenhuma FIR encontrada nos arquivos do VATSpy')
      }

      this.cache = { version: CACHE_VERSION, fetchedAt: new Date().toISOString(), firs }
      await this.writeCache(this.cache)
      this.logger.log(`FIRs carregadas do VATSpy: ${firs.length}`)

      return firs
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)

      if (this.cache) {
        this.logger.warn(`Usando cache antigo de FIRs do VATSpy: ${message}`)
        return this.cache.firs
      }

      this.logger.error(`Erro ao carregar FIRs do VATSpy: ${message}`)
      throw new ServiceUnavailableException(`FIRs do VATSpy indisponiveis: ${message}`)
    }
  }

  private async download(file: string): Promise<string> {
    const response = await fetch(`${RELEASE_URL}/${file}`, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })

    if (!response.ok) {
      throw new Error(`${file} respondeu HTTP ${response.status}`)
    }

    return response.text()
  }

  private parse(boundaries: string, dat: string): WorldFirModel[] {
    const features = (JSON.parse(boundaries) as { features?: BoundaryFeature[] }).features ?? []
    const names = this.parseFirNames(dat)
    const countries = this.parseCountries(dat)
    const firs = new Map<string, WorldFirModel>()

    for (const feature of features) {
      const id = feature.properties?.id ?? ''
      const nome = names.get(id) ?? id

      if (!this.isFir(id, nome)) continue

      const poligonos = this.toPolygons(feature)
      if (poligonos.length === 0) continue

      const existing = firs.get(id)
      if (existing) {
        existing.poligonos.push(...poligonos)
      } else {
        firs.set(id, {
          id,
          nome,
          pais: countries.get(id.slice(0, 2)) ?? countries.get(id.slice(0, 1)) ?? '',
          poligonos,
          rotulo: this.toLabel(feature),
        })
      }
    }

    return [...firs.values()]
  }

  private isFir(id: string, nome: string): boolean {
    return (
      id !== '' &&
      !id.includes('-') &&
      !/\bTMA\b/i.test(nome)
    )
  }

  private parseFirNames(dat: string): Map<string, string> {
    const names = new Map<string, string>()

    for (const columns of this.readSection(dat, 'FIRs')) {
      const boundary = columns[3] || columns[0]
      if (boundary && columns[1] && !names.has(boundary)) {
        names.set(boundary, columns[1])
      }
    }

    return names
  }

  private parseCountries(dat: string): Map<string, string> {
    const countries = new Map<string, string>()

    for (const columns of this.readSection(dat, 'Countries')) {
      if (columns[0] && columns[1]) countries.set(columns[1], columns[0])
    }

    return countries
  }

  private readSection(dat: string, section: string): string[][] {
    const rows: string[][] = []
    let inside = false

    for (const raw of dat.split(/\r?\n/)) {
      const line = raw.trim()

      if (line.startsWith('[')) {
        inside = line === `[${section}]`
      } else if (inside && line && !line.startsWith(';')) {
        rows.push(line.split('|').map((column) => column.trim()))
      }
    }

    return rows
  }

  private toLabel(feature: BoundaryFeature): LatLon | null {
    const lat = Number(feature.properties?.label_lat)
    const lon = Number(feature.properties?.label_lon)

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null

    return [lat, lon]
  }

  private toPolygons(feature: BoundaryFeature): LatLon[][][] {
    const { type, coordinates } = feature.geometry ?? {}

    if (!Array.isArray(coordinates)) return []

    const polygons =
      type === 'Polygon' ? [coordinates] : type === 'MultiPolygon' ? coordinates : []

    return (polygons as unknown[][]).flatMap((rings) => this.convertPolygon(rings))
  }

  private convertPolygon(rings: unknown[]): LatLon[][][] {
    const converted = rings.map((ring) => this.unwrapRing(this.toLatLon(ring)))
    const outer = converted[0]

    if (!outer || outer.length < 3) return []

    const polygon = converted.filter((ring) => ring.length >= 3)
    const lons = outer.map(([, lon]) => lon)
    const result = [polygon]

    if (Math.max(...lons) > 180) result.push(this.shift(polygon, -360))
    if (Math.min(...lons) < -180) result.push(this.shift(polygon, 360))

    return result
  }

  private toLatLon(ring: unknown): LatLon[] {
    if (!Array.isArray(ring)) return []

    const coords: LatLon[] = []

    for (const point of ring as unknown[]) {
      if (!Array.isArray(point)) continue

      const lon = Number(point[0])
      const lat = Number(point[1])

      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) continue

      coords.push([lat, lon])
    }

    return coords
  }

  private unwrapRing(ring: LatLon[]): LatLon[] {
    let offset = 0

    return ring.map(([lat, lon], index) => {
      if (index > 0) {
        const previous = ring[index - 1][1]
        if (lon - previous > 180) offset -= 360
        else if (lon - previous < -180) offset += 360
      }

      return [lat, lon + offset] as LatLon
    })
  }

  private shift(polygon: LatLon[][], delta: number): LatLon[][] {
    return polygon.map((ring) => ring.map(([lat, lon]) => [lat, lon + delta] as LatLon))
  }

  private isFresh(cache: FirCache): boolean {
    const hours = Number(process.env.WORLD_FIR_CACHE_HOURS ?? DEFAULT_CACHE_HOURS)
    return Date.now() - new Date(cache.fetchedAt).getTime() < hours * 3_600_000
  }

  private async readCache(): Promise<FirCache | null> {
    try {
      return JSON.parse(await readFile(this.cachePath, 'utf8')) as FirCache
    } catch {
      return null
    }
  }

  private async writeCache(cache: FirCache): Promise<void> {
    try {
      await mkdir(dirname(this.cachePath), { recursive: true })
      await writeFile(`${this.cachePath}.tmp`, JSON.stringify(cache))
      await rename(`${this.cachePath}.tmp`, this.cachePath)
    } catch (error) {
      this.logger.warn(`Nao foi possivel gravar o cache de FIRs: ${String(error)}`)
    }
  }
}
