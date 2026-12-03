import { Injectable, InternalServerErrorException, Logger } from '@nestjs/common'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { FirModel, LatLon, WorldFirModel } from '../models/notams/fir.model'
import { WorldFirService } from './world-fir.service'

const CACHE_TTL_MS = 24 * 3_600_000

type DiskCache = { fetchedAt: string; firs: FirModel[] }

@Injectable()
export class FirService {
  private readonly logger = new Logger(FirService.name)

  private readonly firUrl =
    process.env.FIR_WFS_URL ||
    'https://geoaisweb.decea.mil.br/geoserver/ICA/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=ICA%3Afir'

  private readonly cachePath = join(
    resolve(process.env.NAV_DATA_DIR ?? 'data'),
    'build',
    'decea',
    'firs.json',
  )

  private cache: { fetchedAt: number; firs: FirModel[] } | null = null

  constructor(private readonly worldFirService: WorldFirService) {}

  async findAll(): Promise<FirModel[]> {
    if (this.cache && Date.now() - this.cache.fetchedAt < CACHE_TTL_MS) {
      return this.cache.firs
    }

    try {
      const xml = await this.fetchText(this.firUrl)
      const firs = this.parseFirXml(xml)

      this.logger.log(`FIRs carregadas via WFS XML: ${firs.length}`)

      if (firs.length > 0) {
        this.cache = { fetchedAt: Date.now(), firs }
        await this.writeDiskCache(firs)
      }

      return firs
    } catch (error) {
      if (this.cache) {
        this.logger.warn('DECEA indisponivel: usando FIRs da memoria')
        return this.cache.firs
      }

      const disk = await this.readDiskCache()
      if (disk) {
        this.logger.warn(`DECEA indisponivel: usando FIRs gravadas em ${disk.fetchedAt}`)
        this.cache = { fetchedAt: Date.now() - CACHE_TTL_MS + 600_000, firs: disk.firs }
        return disk.firs
      }

      const reserva = await this.fromVatspy()
      if (reserva.length > 0) {
        this.logger.warn('DECEA indisponivel e sem cache: usando as FIRs do Brasil do VATSpy')
        return reserva
      }

      throw error
    }
  }

  private async fromVatspy(): Promise<FirModel[]> {
    try {
      return (await this.worldFirService.findBrazil()).flatMap((fir) => this.toFirModel(fir))
    } catch {
      return []
    }
  }

  private toFirModel(fir: WorldFirModel): FirModel[] {
    const area = (ring: LatLon[]) => {
      const lats = ring.map(([lat]) => lat)
      const lons = ring.map(([, lon]) => lon)
      return (Math.max(...lats) - Math.min(...lats)) * (Math.max(...lons) - Math.min(...lons))
    }

    const outer = fir.poligonos
      .map((polygon) => polygon[0])
      .filter((ring) => ring && ring.length >= 3)
      .sort((a, b) => area(b) - area(a))[0]

    if (!outer) return []

    return [
      {
        id: `VATSPY_${fir.id}`,
        ident: fir.id,
        nome: fir.nome,
        icaocode: fir.id,
        relatedfir: '',
        tipo: 'FIR',
        coords_latlon: this.closeRing(outer),
        fonte: 'VATSpy',
      },
    ]
  }

  private async readDiskCache(): Promise<DiskCache | null> {
    try {
      const cache = JSON.parse(await readFile(this.cachePath, 'utf8')) as DiskCache
      return Array.isArray(cache.firs) && cache.firs.length > 0 ? cache : null
    } catch {
      return null
    }
  }

  private async writeDiskCache(firs: FirModel[]): Promise<void> {
    try {
      await mkdir(dirname(this.cachePath), { recursive: true })
      const cache: DiskCache = { fetchedAt: new Date().toISOString(), firs }
      await writeFile(`${this.cachePath}.tmp`, JSON.stringify(cache))
      await rename(`${this.cachePath}.tmp`, this.cachePath)
    } catch (error) {
      this.logger.warn(`Nao foi possivel gravar o cache de FIRs do DECEA: ${String(error)}`)
    }
  }

  private async fetchText(url: string): Promise<string> {
    try {
      const response = await fetch(url)

      if (!response.ok) {
        throw new InternalServerErrorException(
          `Falha ao baixar XML de FIR. HTTP ${response.status}`,
        )
      }

      return await response.text()
    } catch (error) {
      this.logger.error('Erro ao baixar XML de FIR', error as Error)
      throw new InternalServerErrorException('Erro ao baixar XML de FIR')
    }
  }

  private parseFirXml(xml: string): FirModel[] {
    const content = String(xml ?? '')
    const firBlocks = this.extractBlocks(content, 'ICA:fir')
    const result: FirModel[] = []

    for (let i = 0; i < firBlocks.length; i++) {
      const block = firBlocks[i]

      const fid = this.extractAttribute(block, 'fid')
      const gid = this.extractTagText(block, 'ICA:gid')
      const ident = this.extractTagText(block, 'ICA:ident').toUpperCase()
      const nome = this.extractTagText(block, 'ICA:nam')
      const icaocode = this.extractTagText(block, 'ICA:icaocode').toUpperCase()
      const tipo = this.extractTagText(block, 'ICA:typ')
      const relatedfir = this.extractTagText(block, 'ICA:relatedfir').toUpperCase()
      const geomBlock = this.extractFirstBlock(block, 'ICA:geom')
      const coords = this.extractGmlCoordinatesFromGeom(geomBlock)

      if (!ident || coords.length < 3) {
        continue
      }

      result.push({
        id: fid || gid || ident || `FIR_${i + 1}`,
        ident,
        nome: nome || ident,
        icaocode,
        relatedfir,
        tipo,
        coords_latlon: coords,
        fonte: 'DECEA',
      })
    }

    return result
  }

  private extractBlocks(xml: string, tagName: string): string[] {
    const escapedTag = this.escapeRegex(tagName)
    const regex = new RegExp(`<${escapedTag}\\b[^>]*>[\\s\\S]*?<\\/${escapedTag}>`, 'gi')
    return xml.match(regex) ?? []
  }

  private extractFirstBlock(xml: string, tagName: string): string {
    const blocks = this.extractBlocks(xml, tagName)
    return blocks[0] ?? ''
  }

  private extractTagText(xml: string, tagName: string): string {
    const escapedTag = this.escapeRegex(tagName)
    const regex = new RegExp(`<${escapedTag}\\b[^>]*>([\\s\\S]*?)<\\/${escapedTag}>`, 'i')
    const match = xml.match(regex)

    if (!match) {
      return ''
    }

    return this.decodeXml(match[1].trim())
  }

  private extractAttribute(xml: string, attributeName: string): string {
    const escapedAttribute = this.escapeRegex(attributeName)
    const regex = new RegExp(`${escapedAttribute}="([^"]*)"`, 'i')
    const match = xml.match(regex)

    if (!match) {
      return ''
    }

    return this.decodeXml(match[1].trim())
  }

  private extractGmlCoordinatesFromGeom(geomBlock: string): LatLon[] {
    if (!geomBlock) {
      return []
    }

    const coordinatesBlocks = this.extractBlocks(geomBlock, 'gml:coordinates')
    const longestCoordinates = coordinatesBlocks
      .map((block) => this.extractTagText(block, 'gml:coordinates'))
      .sort((a, b) => b.length - a.length)[0]

    if (!longestCoordinates) {
      return []
    }

    return this.parseGmlCoordinates(longestCoordinates)
  }

  private parseGmlCoordinates(value: string): LatLon[] {
    const text = String(value ?? '')
      .replace(/\s+/g, ' ')
      .trim()

    if (!text) {
      return []
    }

    const coords: LatLon[] = []
    const pairs = text.split(' ')

    for (const pair of pairs) {
      const parts = pair.split(',')

      if (parts.length < 2) {
        continue
      }

      const lon = Number(parts[0])
      const lat = Number(parts[1])

      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        continue
      }

      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        continue
      }

      coords.push([lat, lon])
    }

    return this.closeRing(coords)
  }

  private closeRing(coords: LatLon[]): LatLon[] {
    if (coords.length < 3) {
      return coords
    }

    const normalized = [...coords]
    const first = normalized[0]
    const last = normalized[normalized.length - 1]

    if (first[0] !== last[0] || first[1] !== last[1]) {
      normalized.push(first)
    }

    return normalized
  }

  private decodeXml(value: string): string {
    return String(value ?? '')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .trim()
  }

  private escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }
}