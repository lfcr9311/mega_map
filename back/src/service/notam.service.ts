import { Injectable } from '@nestjs/common'
import { XMLParser } from 'fast-xml-parser'
import { readFile } from 'node:fs/promises'
import { EnvService } from '../config/env.service'
import { PrismaService } from '../prisma/prisma.service'
import { NavDataService } from '../nav/data/nav-data.service'
import type { NavGraph } from '../nav/graph/nav-graph'
import {
  AeroviaLinhaModel,
  AeroviasResponseModel,
  AeroviaUruguayCsvRowModel,
  AeroviaUruguayModel,
  AiswebItemModel,
  AiswebResponseModel,
  AeroportoModel,
  AreaNotamApiModel,
  GeoJsonFeatureModel,
  GeoJsonGeometryModel,
  GeoJsonResponseModel,
  LatLon,
  RotaRplModel,
  RotaPeriodoModel,
  WaypointModel,
} from '../models/notams/aisweb-response.model'
import { NotamModel } from '../models/notams/notam'
import { NotamReadStateService } from './notam-read-state.service'
import { SpecialAreasService } from './special-areas.service'
import { FaaNotamService } from './faa-notam.service'
import {
  normalizarDesignador,
  OpenAipService,
  type AreaOpenAip,
} from './openaip.service'
import { NotamClassifier } from './parsing/notam-classifier'
import {
  NotamGeometry,
  type ExtractedGeometry,
  type GeometryParserType,
} from './parsing/notam-geometry'
import { RplParser } from './parsing/rpl-parser'
import { WaypointRowParser } from './parsing/waypoint-row'
import { normalizeIdent } from './parsing/primitives'

type AiswebQuery = {
  fir?: string
  icaocode?: string
  dist?: string
  minutes?: number
}

@Injectable()
export class NotamsService {
  constructor(
    private readonly envService: EnvService,
    private readonly notamReadStateService: NotamReadStateService,
    private readonly prisma: PrismaService,
    private readonly navData: NavDataService,
    private readonly specialAreas: SpecialAreasService,
    private readonly faa: FaaNotamService,
    private readonly openAip: OpenAipService,
  ) {}

  private readonly classifier = new NotamClassifier()
  private readonly geometry = new NotamGeometry(this.classifier)
  private readonly rpl = new RplParser()
  private readonly waypoints = new WaypointRowParser()

  aiswebFailures = 0

  private readonly parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '',
    trimValues: true,
    parseTagValue: false,
  })

  private readonly targetFirs = ['SBCW', 'SBBS', 'SBRE', 'SBAZ', 'SBAO']
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms))
  }

  private normalizeReadKey(
    sourceId?: string | null,
    numeroNotam?: string | null,
  ): string {
    return `${String(sourceId ?? '').trim()}::${String(numeroNotam ?? '')
      .trim()
      .toUpperCase()}`
  }

  private logSourceFailure(source: string, error: unknown) {
    console.error(`[FAILSAFE] fonte indisponível: ${source}`, error)
    if (source.startsWith('AISWEB')) this.aiswebFailures += 1
  }

  private async withFallback<T>(
    source: string,
    fallback: T,
    operation: () => Promise<T>,
  ): Promise<T> {
    try {
      return await operation()
    } catch (error) {
      this.logSourceFailure(source, error)
      return fallback
    }
  }

  private parseNotamDate(raw?: string | null): Date | null {
    if (!raw) return null

    const value = String(raw).trim().toUpperCase()

    if (!value || value === 'PERM' || value === 'UFN') {
      return null
    }

    const compact = value.replace(/\s+/g, '')
    const digits = compact.replace(/EST$/, '')

    if (/^\d{10}$/.test(digits)) {
      const year = 2000 + Number(digits.slice(0, 2))
      const month = Number(digits.slice(2, 4)) - 1
      const day = Number(digits.slice(4, 6))
      const hour = Number(digits.slice(6, 8))
      const minute = Number(digits.slice(8, 10))

      const parsed = new Date(Date.UTC(year, month, day, hour, minute))
      if (Number.isNaN(parsed.getTime())) {
        return null
      }

      return parsed
    }

    const parsed = new Date(value)
    if (Number.isNaN(parsed.getTime())) {
      return null
    }

    return parsed
  }

  private isNotamWithinCurrentWindow(
    item: AiswebItemModel,
    now = new Date(),
  ): boolean {
    const status = String(item.status ?? '')
      .trim()
      .toUpperCase()
    const validFrom = this.parseNotamDate(item.b)
    const validTo = this.parseNotamDate(item.c)

    if (status && status !== 'ACTIVE') {
      return false
    }

    if (validFrom) {
      const validFromWithAdvance = new Date(
        validFrom.getTime() -
          this.envService.notamAdvanceDays * 24 * 60 * 60 * 1000,
      )
      if (now < validFromWithAdvance) {
        return false
      }
    }

    if (validTo && now > validTo) {
      return false
    }

    return true
  }

  private normalizeItems(xml: string): AiswebItemModel[] {
    const parsed = this.parser.parse(xml) as AiswebResponseModel
    const rawItems = parsed?.aisweb?.notam?.item

    if (!rawItems) {
      return []
    }

    return Array.isArray(rawItems) ? rawItems : [rawItems]
  }

  private toModel(item: AiswebItemModel): NotamModel {
    return new NotamModel({
      id: item.id,
      number: item.n ?? item.number ?? '',
      qcode: item.cod ?? null,
      status: item.status ?? null,
      category: item.cat ?? null,
      dist: item.dist ?? null,
      type: item.tp ?? null,
      issuedAt: this.parseNotamDate(item.dt),
      location: item.loc ?? null,
      fir: item.fir ?? null,
      validFromRaw: item.b ?? null,
      validToRaw: item.c ?? null,
      validFrom: this.parseNotamDate(item.b),
      validTo: this.parseNotamDate(item.c),
      dailyWindowsRaw: item.d ?? null,
      textE: item.e ?? null,
      lowerLimit: item.f ?? item.lower ?? null,
      upperLimit: item.g ?? item.upper ?? null,
      geo: item.geo ?? null,
      geoUrl: item.geo_url ?? null,
      traffic: item.traffic ?? null,
      purpose: item.purpose ?? null,
      scope: item.scope ?? null,
      rawPayload: JSON.stringify(item),
    })
  }

  private normalizeFir(value?: string | null): string {
    return String(value ?? '')
      .trim()
      .toUpperCase()
  }

  private isTargetFir(value?: string | null): boolean {
    return this.targetFirs.includes(this.normalizeFir(value))
  }

  private extractTargetFirsFromLoc(loc?: string | null): string[] {
    const value = String(loc ?? '')
      .trim()
      .toUpperCase()
    if (!value) return []

    const matches = value.match(/\bSB[A-Z]{2}\b/g) ?? []
    const unique = new Set<string>()

    for (const token of matches) {
      if (this.isTargetFir(token)) {
        unique.add(token)
      }
    }

    return Array.from(unique)
  }

  private resolveItemTargetFirs(item: AiswebItemModel): string[] {
    if (item.fonte === 'FAA') {
      const fir = this.normalizeFir(item.fir)
      return fir ? [fir] : []
    }

    const resolved = new Set<string>()

    const fir = this.normalizeFir(item.fir)
    if (this.isTargetFir(fir)) {
      resolved.add(fir)
    }

    for (const locFir of this.extractTargetFirsFromLoc(item.loc)) {
      resolved.add(locFir)
    }

    return Array.from(resolved).sort()
  }

  private buildAiswebUrl(query: AiswebQuery): string {
    const params = new URLSearchParams({
      apiKey: this.envService.aiswebApiKey,
      apiPass: this.envService.aiswebApiPass,
      area: this.envService.aiswebArea,
      dist: query.dist ?? this.envService.aiswebDists[0] ?? 'N',
      all: this.envService.aiswebAll,
      minutes: String(query.minutes ?? this.envService.aiswebMinutes),
    })

    if (query.fir) params.set('fir', query.fir)
    if (query.icaocode) params.set('icaocode', query.icaocode)

    return `${this.envService.aiswebApiUrl}?${params.toString()}`
  }

  private maskAiswebUrl(url: string): string {
    return url.replace(/apiPass=([^&]+)/i, 'apiPass=***')
  }

  private async fetchWithTimeout(
    url: string,
    timeoutMs = 20000,
  ): Promise<Response> {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), timeoutMs)

    try {
      return await fetch(url, {
        method: 'GET',
        signal: controller.signal,
        headers: {
          Accept:
            'application/xml,text/xml,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8',
          'User-Agent': 'Mozilla/5.0 NOTAM Client',
          Connection: 'close',
          'Cache-Control': 'no-cache',
          Pragma: 'no-cache',
        },
      })
    } finally {
      clearTimeout(timeout)
    }
  }

  private async fetchRemoteNotamsXml(
    query: AiswebQuery,
    maxAttempts = 4,
    timeoutMs = 20000,
  ): Promise<string> {
    if (!this.envService.aiswebApiUrl.trim()) {
      throw new Error('AISWEB_API_URL não configurada no .env')
    }

    const url = this.buildAiswebUrl(query)
    const firLabel = `${query.fir ?? query.icaocode ?? 'GERAL'} (${query.dist ?? '-'})`
    let lastError: unknown = null

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        console.log(`[NOTAM] Consultando FIR ${firLabel}`)
        console.log('[NOTAM] URL:', this.maskAiswebUrl(url))
        console.log(`[NOTAM] Tentativa ${attempt}/${maxAttempts}`)

        const response = await this.fetchWithTimeout(url, timeoutMs)

        if (!response.ok) {
          throw new Error(`AISWEB error ${response.status}`)
        }

        const xml = await response.text()

        if (!xml || !xml.trim()) {
          throw new Error('Resposta vazia da AISWEB')
        }

        return xml
      } catch (error) {
        lastError = error
        console.log(
          `[NOTAM] Erro ao consultar ${firLabel} na tentativa ${attempt}:`,
          error,
        )

        if (attempt < maxAttempts) {
          const waitMs = attempt * 2000
          console.log(`[NOTAM] Nova tentativa para ${firLabel} em ${waitMs}ms`)
          await this.sleep(waitMs)
        }
      }
    }

    throw lastError
  }

  async fetchRemoteNotams(query: AiswebQuery): Promise<AiswebItemModel[]> {
    if (process.env.AISWEB_ATIVO?.trim().toLowerCase() === 'false') return []
    const label = query.fir ?? query.icaocode ?? 'GERAL'
    return this.withFallback(`AISWEB ${label}`, [], async () => {
      const xml = await this.fetchRemoteNotamsXml(query)
      return this.normalizeItems(xml)
    })
  }

  async fetchRemoteNotamsFromAllTargetFirs(
    minutes?: number,
  ): Promise<AiswebItemModel[]> {
    if (process.env.AISWEB_ATIVO?.trim().toLowerCase() === 'false') return []

    const consultas = this.envService.aiswebDists.flatMap((dist) =>
      this.targetFirs.map((fir) => ({ fir, dist, minutes })),
    )

    const respostas = await Promise.all(
      consultas.map(async (query) => {
        const items = await this.fetchRemoteNotams(query)
        console.log(
          `[NOTAM] ${query.fir} (${query.dist}): ${items.length} itens`,
        )
        return items.map((item) => ({ ...item, fir: item.fir || query.fir }))
      }),
    )

    return respostas.flat()
  }

  async getRemoteNotams(params?: {
    icaocode?: string
    minutes?: number
  }): Promise<NotamModel[]> {
    const items = await this.fetchRemoteNotams({
      icaocode: params?.icaocode,
      minutes: params?.minutes,
    })

    return items
      .filter((item) => this.isNotamWithinCurrentWindow(item))
      .map((item) => this.toModel(item))
  }

  private isPolygonParser(parser: GeometryParserType): boolean {
    return (
      parser === 'geojson' ||
      parser === 'wkt' ||
      parser === 'geo-dms' ||
      parser === 'textE-dms' ||
      parser === 'aip'
    )
  }

  private isDeactivation(texto?: string | null): boolean {
    return /\b(DESATIVAD[OA]S?|DEACTIVATED|CANCELAD[OA]S?|SUSPENS[OA]S?|SUSPENDED|WITHDRAWN)\b/.test(
      String(texto ?? '').toUpperCase(),
    )
  }

  private async aipAreasByIdent(): Promise<Map<string, LatLon[]>> {
    try {
      const areas = await this.specialAreas.findAll()
      return new Map(
        areas
          .filter((area) => area.coords_latlon.length >= 4)
          .map((area) => [area.ident.toUpperCase(), area.coords_latlon]),
      )
    } catch {
      return new Map()
    }
  }

  private aipActivation(
    item: AiswebItemModel,
    aip: Map<string, LatLon[]>,
  ): { ident: string; coords: LatLon[] } | null {
    const texto = String(item.e ?? '')
      .toUpperCase()
      .replace(/\s+/g, ' ')
      .trim()
    const citacao = texto.match(/^\(?SB([RDP])\s*-?\s*(\d{1,4})\b/)
    if (!citacao) return null
    if (/\d{4,6}(?:[.,]\d+)?\s*\/?\s*[NS]/.test(texto)) return null

    const ident = `${citacao[1]}${Number(citacao[2])}`
    const coords = aip.get(ident)
    return coords ? { ident: `SB${ident}`, coords } : null
  }

  private dedupeAreaKey(fir: string, item: AiswebItemModel): string {
    const numero = String(item.n ?? item.number ?? '')
      .trim()
      .toUpperCase()
    const id = String(item.id ?? '').trim()
    return `${fir}::${numero}::${id}`
  }

  async getAreasNotamAgrupadas(
    incluirLidos = true,
  ): Promise<Record<string, AreaNotamApiModel[]>> {
    return this.buildAreas(await this.allNotamItems(), incluirLidos)
  }

  async findAreasFromApiByTargetFirs(
    minutes?: number,
    options?: {
      incluirLidos?: boolean
      fonte?: 'AISWEB' | 'FAA'
      regioes?: string[]
    },
  ): Promise<Record<string, AreaNotamApiModel[]>> {
    const janela =
      typeof minutes === 'number' && Number.isFinite(minutes)
        ? minutes
        : undefined
    const items = await this.allNotamItems(janela, options)
    return this.buildAreas(items, options?.incluirLidos ?? false)
  }

  private cacheNotams: { versao: number; itens: AiswebItemModel[] } | null =
    null
  private versaoNotams = 0

  invalidarCacheNotams() {
    this.versaoNotams++
  }

  private fonteAtiva(fonte: string) {
    const chave = fonte === 'FAA' ? 'FAA_ATIVO' : 'AISWEB_ATIVO'
    return process.env[chave]?.trim().toLowerCase() !== 'false'
  }

  private async itensDoBanco(): Promise<AiswebItemModel[]> {
    if (this.cacheNotams?.versao === this.versaoNotams)
      return this.cacheNotams.itens
    const versao = this.versaoNotams
    const linhas = await this.prisma.notam.findMany({
      where: {
        removido: false,
        OR: [
          { validoAte: null },
          { validoAte: { gte: new Date(Date.now() - 86_400_000) } },
        ],
      },
      orderBy: { seq: 'asc' },
    })
    const itens = linhas.map((l): AiswebItemModel => ({
      ...(l.item as unknown as AiswebItemModel),
      fonte: l.fonte as 'AISWEB' | 'FAA',
      fir: l.fir,
      _geometria: l.geometria ?? undefined,
    }))
    this.cacheNotams = { versao, itens }
    return itens
  }

  private async allNotamItems(
    _minutes?: number,
    filtro?: { fonte?: 'AISWEB' | 'FAA'; regioes?: string[] },
  ): Promise<AiswebItemModel[]> {
    const regioes = filtro?.regioes?.length ? new Set(filtro.regioes) : null
    return (await this.itensDoBanco()).filter((item) => {
      const fonte = item.fonte ?? 'AISWEB'
      if (!this.fonteAtiva(fonte)) return false
      if (filtro?.fonte && filtro.fonte !== fonte) return false
      if (
        regioes &&
        fonte === 'FAA' &&
        !regioes.has(String(item.fir ?? '').charAt(0))
      )
        return false
      return true
    })
  }

  private geometriaDe(item: AiswebItemModel): ExtractedGeometry {
    return (
      (item._geometria as ExtractedGeometry | undefined) ??
      this.geometry.extractGeometryFromItem(item)
    )
  }

  calcularGeometria(item: AiswebItemModel): ExtractedGeometry {
    return this.geometry.extractGeometryFromItem(item)
  }

  private contentKey(
    item: AiswebItemModel,
    geometry: ExtractedGeometry,
  ): string {
    const r = (v: number) => v.toFixed(3)
    const forma =
      geometry.parser === 'circle'
        ? `C:${r(geometry.center[0])},${r(geometry.center[1])}:${Math.round(geometry.radius_m)}`
        : `P:${geometry.coords
            .slice(0, 4)
            .map(([lat, lon]) => `${r(lat)},${r(lon)}`)
            .join(';')}`
    return `${item.c ?? ''}|${item.f ?? ''}|${item.g ?? ''}|${forma}`
  }

  private precisaDesenhoExterno(
    item: AiswebItemModel,
    geometry: ExtractedGeometry,
  ): boolean {
    if (item.fonte !== 'FAA') return false
    if (geometry.parser === 'none') return true
    return (
      geometry.parser === 'circle' &&
      !/\b(RADIUS|RDO|RADIO)\b/i.test(item.e ?? '')
    )
  }

  private designadoresNoTexto(texto?: string | null): string[] {
    const encontrados: string[] = []
    const re = /\b((?:[A-Z]{2})?[RDPW]-?\d{1,4}[A-Z]{0,2}\d?)\b(?!\s*\/\s*\d)/g
    for (const m of String(texto ?? '')
      .toUpperCase()
      .matchAll(re)) {
      const d = normalizarDesignador(m[1])
      if (!encontrados.includes(d)) encontrados.push(d)
    }
    return encontrados
  }

  private async buildAreas(
    items: AiswebItemModel[],
    incluirLidos: boolean,
  ): Promise<Record<string, AreaNotamApiModel[]>> {
    const readStates = await this.notamReadStateService.getReadStates()

    const readMap = new Set(
      readStates
        .filter((item) => item.lido)
        .map((item) => this.normalizeReadKey(item.sourceId, item.numeroNotam)),
    )
    const numerosLidos = new Set(
      readStates
        .filter((item) => item.lido)
        .map((item) =>
          String(item.numeroNotam ?? '')
            .trim()
            .toUpperCase(),
        ),
    )

    const grouped: Record<string, AreaNotamApiModel[]> = Object.fromEntries(
      this.targetFirs.map((fir) => [fir, []]),
    )

    const dedupe = new Set<string>()
    const vistos = new Map<string, AreaNotamApiModel[]>()
    const aip = await this.aipAreasByIdent()

    const designadoresPorItem = new Map<AiswebItemModel, string[]>()
    for (const item of items) {
      if (item.fonte !== 'FAA') continue
      const g = this.geometriaDe(item)
      if (!this.precisaDesenhoExterno(item, g)) continue
      const ds = this.designadoresNoTexto(item.e)
      if (ds.length) designadoresPorItem.set(item, ds)
    }
    const externas = designadoresPorItem.size
      ? await this.openAip
          .buscar([...designadoresPorItem.values()].flat())
          .catch(() => new Map<string, AreaOpenAip>())
      : new Map<string, AreaOpenAip>()

    for (const item of items) {
      const numero = String(item.n ?? item.number ?? '')
        .trim()
        .toUpperCase()
      const qcode = this.classifier.normalizeQCode(item.cod)
      const resolvedFirs = this.resolveItemTargetFirs(item)
      const areaKind = this.classifier.inferAreaKindFromQCode(qcode, item.e)
      const sourceId = String(item.id ?? '').trim()
      const lido =
        readMap.has(this.normalizeReadKey(sourceId, numero)) ||
        numerosLidos.has(numero)

      if (!resolvedFirs.length) continue
      if (!this.isNotamWithinCurrentWindow(item)) continue
      if (!this.classifier.shouldPlotNotamArea(item)) continue

      if (this.isDeactivation(item.e)) continue

      let geometry = this.geometriaDe(item)

      if (geometry.parser === 'ignored-qcode') continue
      if (geometry.parser === 'border-closure-unsupported') continue
      const doOpenAip = (designadoresPorItem.get(item) ?? [])
        .map((d) => externas.get(d))
        .filter((a): a is AreaOpenAip => !!a)

      if (geometry.parser === 'none' && !doOpenAip.length) continue

      if (
        item.fonte === 'FAA' &&
        !doOpenAip.length &&
        geometry.parser === 'circle' &&
        /\bTRIGGER NOTAM\b/i.test(item.e ?? '') &&
        !/\bRADIUS\b/i.test(item.e ?? '')
      )
        continue

      const ativacao =
        geometry.parser === 'circle' ? this.aipActivation(item, aip) : null
      if (ativacao) {
        geometry = {
          parser: 'aip',
          coords: ativacao.coords,
          center: null,
          radius_m: null,
        }
      }

      const variantes: {
        geometry: ExtractedGeometry
        areaAip: string | null
        sufixo: string
      }[] = doOpenAip.length
        ? doOpenAip.map((a, i) => ({
            geometry: {
              parser: 'aip' as const,
              coords: a.coords,
              center: null,
              radius_m: null,
            },
            areaAip: `${a.nome} (OpenAIP)`,
            sufixo: i === 0 ? '' : `#${i}`,
          }))
        : [{ geometry, areaAip: ativacao?.ident ?? null, sufixo: '' }]

      for (const variante of variantes) {
        const geometry = variante.geometry
        const isPolygon =
          geometry.parser !== 'circle' &&
          this.isPolygonParser(geometry.parser) &&
          geometry.coords.length >= 4

        const isCircle =
          geometry.parser === 'circle' &&
          !!geometry.center &&
          !!geometry.radius_m

        if (!isPolygon && !isCircle) continue

        const conteudo = this.contentKey(item, geometry)
        const original = vistos.get(conteudo)
        if (original) {
          for (const area of original) {
            if (lido) area.lido = true
            if (
              numero &&
              area.numero_notam !== numero &&
              !area.duplicatas.includes(numero)
            ) {
              area.duplicatas.push(numero)
            }
          }
          continue
        }
        const criadas: AreaNotamApiModel[] = []
        vistos.set(conteudo, criadas)

        for (const fir of resolvedFirs) {
          const key = this.dedupeAreaKey(fir, item) + variante.sufixo
          if (dedupe.has(key)) continue

          dedupe.add(key)

          grouped[fir] ??= []
          grouped[fir].push({
            nome: `${numero} | ${areaKind}`,
            numero_notam: numero,
            fir_match: fir,
            area_type: this.classifier.inferAreaType(item),
            valid_from: item.b ?? '',
            valid_to: item.c ?? '',
            q_line: item.cod ?? '',
            coords_latlon: isPolygon ? geometry.coords : [],
            texto_notam: item.e ?? '',
            f: item.f ?? '',
            g: item.g ?? '',
            d: item.d ?? '',
            source_id: `${item.id}${variante.sufixo}`,
            geometry_type: isPolygon ? 'POLYGON' : 'CIRCLE',
            center: isCircle ? geometry.center : null,
            radius_m: isCircle ? geometry.radius_m : null,
            lido,
            duplicatas: [],
            area_aip: variante.areaAip,
            fonte: item.fonte ?? 'AISWEB',
          } as AreaNotamApiModel)
          criadas.push(grouped[fir][grouped[fir].length - 1])
        }
      }
    }

    if (!incluirLidos) {
      for (const fir of Object.keys(grouped)) {
        grouped[fir] = grouped[fir].filter((area) => !area.lido)
      }
    }

    return grouped
  }

  async importAeroviasAlta(): Promise<AeroviaLinhaModel[]> {
    return this.withFallback('AEROVIAS_ALTA_URL', [], async () =>
      this.loadAerovias(this.envService.aeroviasAltaUrl),
    )
  }

  async importAeroviasBaixa(): Promise<AeroviaLinhaModel[]> {
    return this.withFallback('AEROVIAS_BAIXA_URL', [], async () =>
      this.loadAerovias(this.envService.aeroviasBaixaUrl),
    )
  }

  async importAeroviasTodas(): Promise<AeroviasResponseModel> {
    const [alta, baixa] = await Promise.all([
      this.importAeroviasAlta(),
      this.importAeroviasBaixa(),
    ])

    return { alta, baixa }
  }

  async importAeroportos(): Promise<AeroportoModel[]> {
    return this.withFallback('AIRPORTS_URL', [], async () => {
      const csv = await this.fetchText(this.envService.airportsUrl)
      if (!csv.trim()) return []

      const lines = csv.split(/\r?\n/).filter((line) => line.trim())

      if (lines.length < 2) return []

      const headers = this.rpl.splitCsvLine(lines[0])
      const idxGpsCode = headers.indexOf('gps_code')
      const idxIdent = headers.indexOf('ident')
      const idxLocalCode = headers.indexOf('local_code')
      const idxLatitude = headers.indexOf('latitude_deg')
      const idxLongitude = headers.indexOf('longitude_deg')
      const idxIsoCountry = headers.indexOf('iso_country')
      const idxType = headers.indexOf('type')

      const byIcao = new Map<string, AeroportoModel>()

      for (let i = 1; i < lines.length; i++) {
        const cols = this.rpl.splitCsvLine(lines[i])

        const gpsCode = (cols[idxGpsCode] ?? '').trim().toUpperCase()
        const ident = (cols[idxIdent] ?? '').trim().toUpperCase()
        const localCode = (cols[idxLocalCode] ?? '').trim().toUpperCase()
        const icao = gpsCode || ident || localCode

        const isoCountry = (cols[idxIsoCountry] ?? '').trim().toUpperCase()
        const type = (cols[idxType] ?? '').trim().toLowerCase()
        const latitude = Number(cols[idxLatitude] ?? '')
        const longitude = Number(cols[idxLongitude] ?? '')

        if (!icao || !/^S[BDIJNSW][A-Z0-9]{2}$/.test(icao)) continue
        if (idxIsoCountry >= 0 && isoCountry !== 'BR') continue
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue
        if (type === 'closed') continue

        if (!byIcao.has(icao)) {
          byIcao.set(icao, {
            icao,
            latitude,
            longitude,
          })
        }
      }

      return Array.from(byIcao.values()).sort((a, b) =>
        a.icao.localeCompare(b.icao),
      )
    })
  }

  async importWaypoints(): Promise<WaypointModel[]> {
    return this.withFallback('WAYPOINTS_URL', [], async () => {
      const source = this.envService.waypointsUrl

      if (!source) {
        return []
      }

      const buffer = await this.fetchBuffer(source)
      if (!buffer.length) return []

      const xlsx = await import('xlsx')
      const workbook = xlsx.read(buffer, { type: 'buffer' })
      const result = new Map<string, WaypointModel>()

      for (const sheetName of workbook.SheetNames) {
        const sheet = workbook.Sheets[sheetName]
        if (!sheet) continue

        const rows = xlsx.utils.sheet_to_json<unknown[]>(sheet, {
          header: 1,
          defval: '',
          raw: false,
        })

        for (const row of rows) {
          const waypoint = this.waypoints.parseWaypointRow(row)

          if (!waypoint) continue
          if (!result.has(waypoint.ident)) {
            result.set(waypoint.ident, waypoint)
          }
        }
      }

      const waypoints = Array.from(result.values()).sort((a, b) =>
        a.ident.localeCompare(b.ident),
      )

      console.log(`[WAYPOINTS] Total carregado: ${waypoints.length}`)

      return waypoints
    })
  }

  async importRpl(source?: string): Promise<RotaRplModel[]> {
    const graph =
      source && source !== 'decea' ? this.navData.resolve(source).graph : null

    return this.withFallback('RPL_DATABASE', [], async () => {
      const [aeroportos, waypoints, rows] = await Promise.all([
        graph ? Promise.resolve<AeroportoModel[]>([]) : this.importAeroportos(),
        graph ? Promise.resolve<WaypointModel[]>([]) : this.importWaypoints(),
        this.prisma.rplFlight.findMany({
          orderBy: [
            { flightNumber: 'asc' },
            { departure: 'asc' },
            { arrival: 'asc' },
            { eobt: 'asc' },
          ],
        }),
      ])

      const airportMap = new Map<string, AeroportoModel>(
        aeroportos.map((airport): [string, AeroportoModel] => [
          normalizeIdent(airport.icao),
          airport,
        ]),
      )

      const waypointMap = new Map<string, WaypointModel>(
        waypoints.map((waypoint): [string, WaypointModel] => [
          normalizeIdent(waypoint.ident),
          waypoint,
        ]),
      )

      const result: RotaRplModel[] = []

      for (const row of rows) {
        const maps = graph
          ? this.rpl.buildGraphMaps(graph, row)
          : { airportMap, waypointMap }
        const rota = this.rpl.parseRplDbRow(
          row,
          maps.airportMap,
          maps.waypointMap,
        )

        if (rota && rota.coords_latlon.length >= 2) {
          result.push(rota)
        }
      }

      console.log(`[RPL] Rotas carregadas do banco: ${result.length}`)

      return result
    })
  }

  private async fetchJson<T>(url: string): Promise<T> {
    if (!url || !/^https?:\/\//i.test(url)) {
      throw new Error(`URL inválida: ${url}`)
    }

    const response = await this.fetchWithTimeout(url, 20000)

    if (!response.ok) {
      throw new Error(`Erro HTTP ${response.status} em ${url}`)
    }

    return response.json() as Promise<T>
  }

  private async fetchBuffer(source: string): Promise<Buffer> {
    if (/^https?:\/\//i.test(source)) {
      const response = await this.fetchWithTimeout(source, 20000)

      if (!response.ok) {
        throw new Error(`Erro HTTP ${response.status} em ${source}`)
      }

      const arrayBuffer = await response.arrayBuffer()
      return Buffer.from(arrayBuffer)
    }

    const path = await import('node:path')
    const filePath = path.join(process.cwd(), source)

    console.log('LENDO ARQUIVO BINARIO:', filePath)

    return readFile(filePath)
  }

  private async fetchText(source: string): Promise<string> {
    if (/^https?:\/\//i.test(source)) {
      const response = await this.fetchWithTimeout(source, 20000)

      if (!response.ok) {
        throw new Error(`Erro HTTP ${response.status} em ${source}`)
      }

      const buffer = await response.arrayBuffer()
      return Buffer.from(buffer).toString('latin1')
    }

    const path = await import('node:path')
    const filePath = path.join(process.cwd(), source)

    console.log('LENDO ARQUIVO:', filePath)

    return readFile(filePath, 'utf-8')
  }

  private toLatLonPair(coordinate: number[]): LatLon {
    return [Number(coordinate[1]), Number(coordinate[0])]
  }

  private extractAeroviaName(properties?: Record<string, any>): string {
    const candidates = [
      properties?.nome,
      properties?.name,
      properties?.ident,
      properties?.sigla,
      properties?.rota,
      properties?.designator,
      properties?.txtident,
      properties?.id,
      properties?.text_designator,
    ]

    for (const candidate of candidates) {
      if (
        candidate !== undefined &&
        candidate !== null &&
        String(candidate).trim()
      ) {
        return String(candidate).trim()
      }
    }

    return properties?.text_designator
      ? String(properties.text_designator).trim()
      : 'NOME DESCONHECIDO'
  }

  private geometryToLines(geometry?: GeoJsonGeometryModel | null): LatLon[][] {
    if (!geometry) return []

    if (geometry.type === 'LineString') {
      return [geometry.coordinates.map((point) => this.toLatLonPair(point))]
    }

    if (geometry.type === 'MultiLineString') {
      return geometry.coordinates.map((line) =>
        line.map((point) => this.toLatLonPair(point)),
      )
    }

    return []
  }

  private async loadAerovias(url: string): Promise<AeroviaLinhaModel[]> {
    const json = await this.fetchJson<GeoJsonResponseModel>(url)
    const features = Array.isArray(json.features) ? json.features : []

    const result: AeroviaLinhaModel[] = []

    for (const feature of features as GeoJsonFeatureModel[]) {
      const nome = this.extractAeroviaName(feature.properties)
      const lines = this.geometryToLines(feature.geometry)

      for (const line of lines) {
        if (line.length < 2) continue

        result.push({
          nome,
          coords_latlon: line,
        })
      }
    }

    return result
  }
}
