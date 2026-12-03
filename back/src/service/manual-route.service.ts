import { BadRequestException, Injectable, Logger } from '@nestjs/common'
import { XMLParser } from 'fast-xml-parser'
import { readFile } from 'fs/promises'
import { join } from 'path'
import { NavDataService } from '../nav/data/nav-data.service'
import type { NavGraph } from '../nav/graph/nav-graph'
import { directFromEnv } from '../nav/routing/astar'
import { Avoidance, AvoidZone } from '../nav/routing/avoidance'
import { desviarRota } from '../nav/routing/detour'
import {
  filterByRunway,
  findOption,
  ProcedureOption,
  procedureOptions,
  SID,
  STAR,
} from '../nav/routing/procedures'
import { NotamZonesService } from '../nav/planner/notam-zones.service'
import { AreaOperacionalService } from './area-operacional.service'
import { ManualAreaService } from './manual-area.service'
import {
  GeoJsonFeatureCollectionModel,
  GeoJsonFeatureModel,
  GeoJsonGeometryModel,
  LatLon,
  ManualRouteAirportModel,
  ManualRouteAirwayModel,
  ManualRouteDetourModel,
  ManualRouteEstimateModel,
  ManualRoutePointModel,
  ManualRouteRequestModel,
  ManualRouteResponseModel,
  ManualRouteSegmentModel,
  ManualRouteProcedureModel,
  ManualRouteProceduresModel,
  ManualRouteWaypointModel,
} from '../models/notams/manual-route.model'

type NavaidRoutePointModel = {
  ident: string
  latitude: number
  longitude: number
  type: 'VOR' | 'NDB'
}

type ManualRouteNamedPointModel = {
  ident: string
  markIndex: number
}

type ManualRouteData = {
  resolvePoint(ident: string, near?: LatLon): ManualRoutePointModel | null
  airwaySegment(
    airway: string,
    from: ManualRoutePointModel,
    to: ManualRoutePointModel,
  ): LatLon[]
}

@Injectable()
export class ManualRouteService {
  private readonly logger = new Logger(ManualRouteService.name)

  private readonly aeroviasAltaUrl =
    process.env.AEROVIAS_ALTA_URL ||
    'https://geoaisweb.decea.mil.br/geoserver/ICA/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=ICA:vw_aerovia_alta_v2&outputFormat=application/json&srsName=EPSG:4326'

  private readonly aeroviasBaixaUrl =
    process.env.AEROVIAS_BAIXA_URL ||
    'https://geoaisweb.decea.mil.br/geoserver/ICA/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=ICA:vw_aerovia_baixa_v2&outputFormat=application/json&srsName=EPSG:4326'

  private readonly waypointsUrl =
    process.env.WAYPOINTS_WFS_URL ||
    'https://geoaisweb.decea.mil.br/geoserver/ICA/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=ICA%3Awaypoint'

  private readonly vorUrl =
    process.env.VOR_WFS_URL ||
    'https://geoaisweb.decea.mil.br/geoserver/ICA/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=ICA%3Avor'

  private readonly ndbUrl =
    process.env.NDB_WFS_URL ||
    'https://geoaisweb.decea.mil.br/geoserver/ICA/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=ICA%3Andb'

  private readonly airportsUrl =
    process.env.AIRPORTS_URL || 'https://ourairports.com/data/airports.csv'

  private readonly parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '',
    trimValues: true,
    parseTagValue: false,
    removeNSPrefix: true,
  })

  private airportsCache: Map<string, ManualRouteAirportModel> | null = null
  private waypointsCache: Map<string, ManualRouteWaypointModel> | null = null
  private navaidsCache: Map<string, NavaidRoutePointModel> | null = null
  private aeroviasCache: ManualRouteAirwayModel[] | null = null

  constructor(
    private readonly navData: NavDataService,
    private readonly notamZones: NotamZonesService,
    private readonly areasOperacionais: AreaOperacionalService,
    private readonly areasManuais: ManualAreaService,
  ) {}

  async buildRoute(
    body: ManualRouteRequestModel,
  ): Promise<ManualRouteResponseModel> {
    const origem = this.normalizeIdent(body.origem)
    const destino = this.normalizeIdent(body.destino)
    const rota = String(body.rota ?? '')
      .trim()
      .toUpperCase()

    if (!origem) {
      throw new BadRequestException('Origem obrigatória')
    }

    if (!destino) {
      throw new BadRequestException('Destino obrigatório')
    }

    if (!rota) {
      throw new BadRequestException('Rota obrigatória')
    }

    const data =
      body.source && body.source !== 'decea'
        ? this.graphData(this.navData.resolve(body.source).graph)
        : await this.deceaData()

    const origemPoint = data.resolvePoint(origem)
    const destinoPoint = data.resolvePoint(destino)

    if (!origemPoint) {
      throw new BadRequestException(`Origem não encontrada: ${origem}`)
    }

    if (!destinoPoint) {
      throw new BadRequestException(`Destino não encontrado: ${destino}`)
    }

    const tokens = this.tokenizeRoute(rota)
    const proc = this.escolherProcedimentos(body, origem, destino, tokens)
    const coords: LatLon[] = []
    const resolve = (ident: string) =>
      data.resolvePoint(ident, coords[coords.length - 1])
    const segmentos: ManualRouteSegmentModel[] = []
    const pontosResolvidos: string[] = []
    const namedPoints: ManualRouteNamedPointModel[] = []

    this.pushCoord(coords, [origemPoint.latitude, origemPoint.longitude])
    this.pushIdent(pontosResolvidos, origem)
    this.addNamedPoint(namedPoints, origem, coords.length)
    if (proc.sid)
      this.inserirProcedimento(
        proc.graph!,
        proc.sid,
        'SID',
        coords,
        namedPoints,
        pontosResolvidos,
        segmentos,
      )

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]

      if (this.isSkipToken(token)) {
        continue
      }

      if (this.isAirwayToken(token)) {
        const previous = tokens[i - 1]
        const next = tokens[i + 1]

        if (!previous || !next) {
          throw new BadRequestException(
            `Aerovia sem ponto inicial/final: ${token}`,
          )
        }

        const fromPoint = resolve(previous)
        const toPoint = resolve(next)

        if (!fromPoint) {
          throw new BadRequestException(
            `Ponto inicial da aerovia não encontrado: ${previous}`,
          )
        }

        if (!toPoint) {
          throw new BadRequestException(
            `Ponto final da aerovia não encontrado: ${next}`,
          )
        }

        const segmentCoords = data.airwaySegment(token, fromPoint, toPoint)

        for (let idx = 0; idx < segmentCoords.length; idx++) {
          this.pushCoord(coords, segmentCoords[idx])

          if (idx === 0) {
            this.addNamedPoint(namedPoints, previous, coords.length)
          }

          if (idx === segmentCoords.length - 1) {
            this.addNamedPoint(namedPoints, next, coords.length)
          }
        }

        segmentos.push({
          type: 'AIRWAY',
          airway: token,
          from: previous,
          to: next,
          coords_latlon: segmentCoords,
        })

        this.pushIdent(pontosResolvidos, previous)
        this.pushIdent(pontosResolvidos, token)
        this.pushIdent(pontosResolvidos, next)

        i += 1
        continue
      }

      const previous = tokens[i - 1]
      const next = tokens[i + 1]

      if (this.isAirwayToken(previous) || this.isAirwayToken(next)) {
        const point = resolve(token)

        if (!point) {
          throw new BadRequestException(`Ponto não encontrado: ${token}`)
        }

        this.pushIdent(pontosResolvidos, token)
        continue
      }

      const point = resolve(token)

      if (!point) {
        throw new BadRequestException(`Ponto não encontrado: ${token}`)
      }

      const coord: LatLon = [point.latitude, point.longitude]
      this.pushCoord(coords, coord)
      this.pushIdent(pontosResolvidos, token)
      this.addNamedPoint(namedPoints, token, coords.length)

      segmentos.push({
        type: 'DCT',
        from: token,
        to: token,
        coords_latlon: [coord],
      })
    }

    if (proc.star)
      this.inserirProcedimento(
        proc.graph!,
        proc.star,
        'STAR',
        coords,
        namedPoints,
        pontosResolvidos,
        segmentos,
      )
    this.pushCoord(coords, [destinoPoint.latitude, destinoPoint.longitude])
    this.pushIdent(pontosResolvidos, destino)
    this.addNamedPoint(namedPoints, destino, coords.length)

    if (coords.length < 2) {
      throw new BadRequestException('Rota sem coordenadas suficientes')
    }

    const desvio =
      body.desviar === false
        ? null
        : await this.desviar(coords, namedPoints, body)
    const rotaCoords = desvio?.coords ?? coords
    const rotaNomeados = desvio?.nomeados ?? namedPoints

    const finalCoords = this.dedupeCoords(rotaCoords)
    const estimativas = this.buildEstimativas(
      rotaNomeados,
      rotaCoords,
      body.horario_decolagem,
      body.velocidade_media_kt,
    )

    return {
      origem,
      destino,
      rota,
      coords_latlon: finalCoords,
      pontos_resolvidos: pontosResolvidos,
      segmentos,
      distancia_total_nm: this.round(this.totalDistanceNm(finalCoords), 2),
      ...(estimativas ? { estimativas } : {}),
      ...(desvio ? { desvio: desvio.info } : {}),
      ...(proc.info ? { procedimentos: proc.info } : {}),
    }
  }

  private escolherProcedimentos(
    body: ManualRouteRequestModel,
    origem: string,
    destino: string,
    tokens: string[],
  ) {
    type Escolha = { opt: ProcedureOption; pista: string | null }
    const vazio = {
      graph: null as NavGraph | null,
      sid: null as Escolha | null,
      star: null as Escolha | null,
      info: null as ManualRouteProceduresModel | null,
    }
    const pedidoSid = body.sid?.trim() || null
    const pedidoStar = body.star?.trim() || null

    let graph: NavGraph
    try {
      graph = this.grafoDesvio(body.source)
    } catch {
      return vazio
    }
    const sids = procedureOptions(graph, origem, SID)
    const stars = procedureOptions(graph, destino, STAR)
    const avisos: string[] = []

    const fixos = tokens.filter((t) => !this.isSkipToken(t))
    const primeiro = fixos[0]
    if (primeiro && sids.some((o) => o.name === primeiro)) {
      tokens.splice(tokens.indexOf(primeiro), 1)
      fixos.shift()
    }
    const ultimo = fixos[fixos.length - 1]
    if (ultimo && stars.some((o) => o.name === ultimo)) {
      tokens.splice(tokens.lastIndexOf(ultimo), 1)
      fixos.pop()
    }
    const nomeSid =
      primeiro && sids.some((o) => o.name === primeiro) ? primeiro : null
    const nomeStar =
      ultimo && stars.some((o) => o.name === ultimo) ? ultimo : null
    if (!pedidoSid && !pedidoStar && !nomeSid && !nomeStar) return vazio

    const pistaSaida = body.pista_saida?.trim() || null
    const pistaChegada = body.pista_chegada?.trim() || null
    const fixoSaida = fixos.find((t) => !this.isAirwayToken(t)) ?? null
    const fixoChegada =
      [...fixos].reverse().find((t) => !this.isAirwayToken(t)) ?? null

    const escolher = (
      opts: ProcedureOption[],
      pedido: string | null,
      nome: string | null,
      pista: string | null,
      fixo: string | null,
      tipo: 'SID' | 'STAR',
    ): Escolha | null => {
      const ponta = (o: ProcedureOption) => {
        const c = o.chain(pista)
        return c.length
          ? graph.idents[tipo === 'SID' ? c[c.length - 1] : c[0]]
          : null
      }
      if (pedido && pedido !== 'auto') {
        const opt = findOption(opts, pedido)
        if (!opt) {
          avisos.push(
            `${tipo} ${pedido} não existe em ${tipo === 'SID' ? origem : destino}.`,
          )
          return null
        }
        if (fixo && ponta(opt) !== fixo) {
          avisos.push(
            `A ${tipo} ${opt.label} ${tipo === 'SID' ? 'termina' : 'começa'} em ${ponta(opt)}, não em ${fixo}: ligada por DCT.`,
          )
        }
        return { opt, pista }
      }
      const candidatos = filterByRunway(
        nome ? opts.filter((o) => o.name === nome) : opts,
        pista,
      )
      const opt =
        candidatos.find((o) => fixo && ponta(o) === fixo) ??
        (nome ? (candidatos[0] ?? null) : null)
      if (!opt) {
        avisos.push(
          `Nenhuma ${tipo} de ${tipo === 'SID' ? origem : destino}${pista ? ` (RWY ${pista})` : ''} ` +
            `${tipo === 'SID' ? 'termina' : 'começa'} em ${fixo ?? '?'}.`,
        )
        return null
      }
      return { opt, pista }
    }

    const sid =
      pedidoSid || nomeSid
        ? escolher(sids, pedidoSid, nomeSid, pistaSaida, fixoSaida, 'SID')
        : null
    const star =
      pedidoStar || nomeStar
        ? escolher(
            stars,
            pedidoStar,
            nomeStar,
            pistaChegada,
            fixoChegada,
            'STAR',
          )
        : null
    const out = (e: Escolha | null): ManualRouteProcedureModel | null =>
      e
        ? {
            nome: e.opt.name,
            transicao: e.opt.entry.transition,
            pista: e.pista,
            pontos: e.opt.chain(e.pista).map((n) => graph.idents[n]),
          }
        : null
    return {
      graph,
      sid,
      star,
      info: { sid: out(sid), star: out(star), avisos },
    }
  }

  private inserirProcedimento(
    graph: NavGraph,
    escolha: { opt: ProcedureOption; pista: string | null },
    tipo: 'SID' | 'STAR',
    coords: LatLon[],
    namedPoints: ManualRouteNamedPointModel[],
    pontosResolvidos: string[],
    segmentos: ManualRouteSegmentModel[],
  ) {
    const chain = escolha.opt.chain(escolha.pista)
    if (!chain.length) return
    const trecho: LatLon[] = chain.map((n) => [graph.lats[n], graph.lons[n]])
    for (let k = 0; k < chain.length; k++) {
      this.pushCoord(coords, trecho[k])
      this.addNamedPoint(namedPoints, graph.idents[chain[k]], coords.length)
    }
    const de = graph.idents[chain[0]]
    const para = graph.idents[chain[chain.length - 1]]
    if (tipo === 'SID') {
      this.pushIdent(pontosResolvidos, escolha.opt.name)
      this.pushIdent(pontosResolvidos, para)
    } else {
      this.pushIdent(pontosResolvidos, de)
      this.pushIdent(pontosResolvidos, escolha.opt.name)
    }
    segmentos.push({
      type: tipo,
      airway: escolha.opt.name,
      from: de,
      to: para,
      coords_latlon: trecho,
    })
  }

  private async desviar(
    coords: LatLon[],
    namedPoints: ManualRouteNamedPointModel[],
    body: ManualRouteRequestModel,
  ): Promise<{
    coords: LatLon[]
    nomeados: ManualRouteNamedPointModel[]
    info: ManualRouteDetourModel
  } | null> {
    const de = new Set(
      Array.isArray(body.desviar_de) ? body.desviar_de : ['NOTAM', 'MANUAL'],
    )
    const zonas: { id: string; polygon: LatLon[] }[] = []
    if (de.has('NOTAM')) {
      const { zones: notams } = await this.notamZones.current()
      const escolhidos = Array.isArray(body.avoid_notam_ids)
        ? new Set(body.avoid_notam_ids)
        : null
      zonas.push(
        ...(escolhidos ? notams.filter((z) => escolhidos.has(z.id)) : notams),
      )
    }
    if (de.has('MANUAL')) {
      zonas.push(
        ...(await this.areasManuais.zonas()),
        ...(await this.areasOperacionais.zonas()),
      )
    }
    if (!zonas.length) return null

    const graph = this.grafoDesvio(body.source)
    const nomePorIndice = new Map(
      namedPoints.map((p) => [p.markIndex - 1, p.ident]),
    )
    const pontos = coords.map(([lat, lon], k) => ({
      lat,
      lon,
      ident: nomePorIndice.get(k),
    }))
    const av = new Avoidance(
      graph,
      zonas.map((z) => new AvoidZone(z.id, z.polygon)),
    )
    const r = desviarRota(graph, pontos, av, directFromEnv())
    if (!r.trechos.length && !r.avisos.length) return null

    const novas = r.pontos.map((p): LatLon => [p.lat, p.lon])
    const nomeados: ManualRouteNamedPointModel[] = []
    r.pontos.forEach((p, k) => {
      if (p.ident) this.addNamedPoint(nomeados, p.ident, k + 1)
    })

    return {
      coords: novas,
      nomeados,
      info: {
        trechos: r.trechos,
        avisos: r.avisos,
        coords_originais: this.dedupeCoords(coords),
        distancia_original_nm: this.round(
          this.totalDistanceNm(this.dedupeCoords(coords)),
          2,
        ),
      },
    }
  }

  private grafoDesvio(source?: string): NavGraph {
    try {
      return this.navData.resolve(source).graph
    } catch {
      return this.navData.resolve().graph
    }
  }

  private async deceaData(): Promise<ManualRouteData> {
    const [airports, waypoints, navaids, aerovias] = await Promise.all([
      this.getAirports(),
      this.getWaypoints(),
      this.getNavaids(),
      this.getAerovias(),
    ])

    return {
      resolvePoint: (ident) =>
        this.resolvePoint(ident, airports, waypoints, navaids),
      airwaySegment: (airway, from, to) =>
        this.resolveAirwaySegment(
          airway,
          [from.latitude, from.longitude],
          [to.latitude, to.longitude],
          aerovias,
        ),
    }
  }

  private graphData(graph: NavGraph): ManualRouteData {
    return {
      resolvePoint: (ident, near) => {
        const key = this.normalizeIdent(ident)
        const airport = graph.byIcao.get(key)
        const node = airport ?? graph.resolveIdent(key, near, true)
        if (node === null) return null

        return {
          ident: key,
          latitude: graph.lats[node],
          longitude: graph.lons[node],
          type: airport !== undefined ? 'AIRPORT' : 'WAYPOINT',
        }
      },
      airwaySegment: (airway, from, to) => {
        if (!graph.hasAirway(airway)) {
          throw new BadRequestException(`Aerovia não encontrada: ${airway}`)
        }

        const nodes = graph.airwaySegment(airway, from.ident, to.ident, [
          from.latitude,
          from.longitude,
        ])

        if (!nodes) {
          throw new BadRequestException(
            `Não foi possível recortar a aerovia ${airway}`,
          )
        }

        return nodes.map((node): LatLon => graph.coord(node))
      },
    }
  }

  private buildEstimativas(
    namedPoints: ManualRouteNamedPointModel[],
    coords: LatLon[],
    horarioDecolagem?: string,
    velocidadeMediaKt?: number,
  ): ManualRouteEstimateModel[] | undefined {
    const hasHorario = !!String(horarioDecolagem ?? '').trim()
    const hasVelocidade =
      velocidadeMediaKt !== undefined && velocidadeMediaKt !== null

    if (!hasHorario && !hasVelocidade) {
      return undefined
    }

    if (!hasHorario || !hasVelocidade) {
      throw new BadRequestException(
        'Informe horário de decolagem e velocidade média juntos para calcular os horários estimados.',
      )
    }

    const takeoffMinutes = this.parseZuluTime(horarioDecolagem)

    if (takeoffMinutes === null) {
      throw new BadRequestException(
        'Horário de decolagem inválido. Use o formato HHMM em Zulu.',
      )
    }

    if (
      !Number.isFinite(velocidadeMediaKt) ||
      (velocidadeMediaKt as number) <= 0
    ) {
      throw new BadRequestException(
        'Velocidade média inválida. Informe um valor em nós maior que zero.',
      )
    }

    return namedPoints.map((point) => {
      const distanceNm = this.round(
        this.totalDistanceNm(coords.slice(0, point.markIndex)),
        2,
      )
      const elapsedMin = Math.round(
        (distanceNm / (velocidadeMediaKt as number)) * 60,
      )
      const totalMin = takeoffMinutes + elapsedMin
      const [latitude, longitude] = coords[point.markIndex - 1]

      return {
        ident: point.ident,
        latitude,
        longitude,
        distancia_acumulada_nm: distanceNm,
        tempo_decorrido_min: elapsedMin,
        horario_zulu: this.formatZuluTime(totalMin),
        dias_adicionais: Math.floor(totalMin / 1440),
      }
    })
  }

  private parseZuluTime(value?: string): number | null {
    const v = String(value ?? '').trim()

    if (!/^\d{4}$/.test(v)) {
      return null
    }

    const hh = Number(v.slice(0, 2))
    const mm = Number(v.slice(2, 4))

    if (hh > 23 || mm > 59) {
      return null
    }

    return hh * 60 + mm
  }

  private formatZuluTime(totalMinutes: number): string {
    const normalized = ((totalMinutes % 1440) + 1440) % 1440
    const hh = Math.floor(normalized / 60)
    const mm = normalized % 60

    return `${String(hh).padStart(2, '0')}${String(mm).padStart(2, '0')}`
  }

  private addNamedPoint(
    list: ManualRouteNamedPointModel[],
    ident: string,
    markIndex: number,
  ) {
    const normalized = this.normalizeIdent(ident)

    if (!normalized) return

    const last = list[list.length - 1]

    if (last && last.ident === normalized) return

    list.push({ ident: normalized, markIndex })
  }

  private async getAirports(): Promise<Map<string, ManualRouteAirportModel>> {
    if (this.airportsCache) {
      return this.airportsCache
    }

    const csv = await this.fetchText(this.airportsUrl)
    const airports = this.parseAirportsCsv(csv)

    this.airportsCache = airports
    this.logger.log(`Aeroportos carregados: ${airports.size}`)

    return airports
  }

  private async getWaypoints(): Promise<Map<string, ManualRouteWaypointModel>> {
    if (this.waypointsCache) {
      return this.waypointsCache
    }

    const xml = await this.fetchText(this.waypointsUrl)
    const waypoints = this.parseWaypointsXml(xml)

    this.waypointsCache = waypoints
    this.logger.log(`Waypoints carregados: ${waypoints.size}`)

    return waypoints
  }

  private async getNavaids(): Promise<Map<string, NavaidRoutePointModel>> {
    if (this.navaidsCache) {
      return this.navaidsCache
    }

    const [vorXml, ndbXml] = await Promise.all([
      this.fetchText(this.vorUrl),
      this.fetchText(this.ndbUrl),
    ])

    const result = new Map<string, NavaidRoutePointModel>()

    for (const item of this.parseNavaidsXml(vorXml, 'VOR')) {
      result.set(item.ident, item)
    }

    for (const item of this.parseNavaidsXml(ndbXml, 'NDB')) {
      result.set(item.ident, item)
    }

    this.navaidsCache = result
    this.logger.log(`Navaids carregados para rota manual: ${result.size}`)

    return result
  }

  private async getAerovias(): Promise<ManualRouteAirwayModel[]> {
    if (this.aeroviasCache) {
      return this.aeroviasCache
    }

    const [alta, baixa] = await Promise.all([
      this.fetchJson<GeoJsonFeatureCollectionModel>(this.aeroviasAltaUrl),
      this.fetchJson<GeoJsonFeatureCollectionModel>(this.aeroviasBaixaUrl),
    ])

    const aerovias = [
      ...this.parseAeroviasGeoJson(alta),
      ...this.parseAeroviasGeoJson(baixa),
    ]

    this.aeroviasCache = aerovias
    this.logger.log(`Aerovias carregadas: ${aerovias.length}`)

    return aerovias
  }

  private resolveAirwaySegment(
    airwayName: string,
    from: LatLon,
    to: LatLon,
    aerovias: ManualRouteAirwayModel[],
  ): LatLon[] {
    const candidates = aerovias.filter(
      (aerovia) => this.normalizeIdent(aerovia.nome) === airwayName,
    )

    if (!candidates.length) {
      throw new BadRequestException(`Aerovia não encontrada: ${airwayName}`)
    }

    let bestSegment: LatLon[] = []
    let bestScore = Number.POSITIVE_INFINITY

    for (const aerovia of candidates) {
      if (aerovia.coords_latlon.length < 2) continue

      const fromIndex = this.findNearestIndex(aerovia.coords_latlon, from)
      const toIndex = this.findNearestIndex(aerovia.coords_latlon, to)

      if (fromIndex < 0 || toIndex < 0) continue

      const fromDistance = this.distanceMeters(
        aerovia.coords_latlon[fromIndex],
        from,
      )
      const toDistance = this.distanceMeters(aerovia.coords_latlon[toIndex], to)
      const score = fromDistance + toDistance

      const segment = this.sliceLine(aerovia.coords_latlon, fromIndex, toIndex)

      if (segment.length >= 2 && score < bestScore) {
        bestScore = score
        bestSegment = segment
      }
    }

    if (bestSegment.length < 2) {
      throw new BadRequestException(
        `Não foi possível recortar a aerovia ${airwayName}`,
      )
    }

    return this.dedupeCoords([from, ...bestSegment, to])
  }

  private resolvePoint(
    ident: string,
    airports: Map<string, ManualRouteAirportModel>,
    waypoints: Map<string, ManualRouteWaypointModel>,
    navaids: Map<string, NavaidRoutePointModel>,
  ): ManualRoutePointModel | null {
    const key = this.normalizeIdent(ident)

    const airport = airports.get(key)
    if (airport) {
      return {
        ident: airport.ident,
        latitude: airport.latitude,
        longitude: airport.longitude,
        type: 'AIRPORT',
      }
    }

    const waypoint = waypoints.get(key)
    if (waypoint) {
      return {
        ident: waypoint.ident,
        latitude: waypoint.latitude,
        longitude: waypoint.longitude,
        type: 'WAYPOINT',
      }
    }

    const navaid = navaids.get(key)
    if (navaid) {
      return {
        ident: navaid.ident,
        latitude: navaid.latitude,
        longitude: navaid.longitude,
        type: 'WAYPOINT',
      }
    }

    return null
  }

  private parseAeroviasGeoJson(
    payload: GeoJsonFeatureCollectionModel,
  ): ManualRouteAirwayModel[] {
    const features = Array.isArray(payload?.features) ? payload.features : []
    const result: ManualRouteAirwayModel[] = []

    for (const feature of features) {
      const nome = this.extractAirwayName(feature)
      const lines = this.geometryToLines(feature.geometry)

      if (!nome) continue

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

  private extractAirwayName(feature: GeoJsonFeatureModel): string {
    const properties = feature.properties ?? {}

    const candidates = [
      properties.text_designator,
      properties.designator,
      properties.nome,
      properties.name,
      properties.ident,
      properties.txtident,
      properties.rota,
      properties.id,
    ]

    for (const value of candidates) {
      const text = this.normalizeIdent(String(value ?? ''))
      if (text) return text
    }

    return ''
  }

  private geometryToLines(geometry?: GeoJsonGeometryModel | null): LatLon[][] {
    if (!geometry) return []

    if (geometry.type === 'LineString') {
      return [
        geometry.coordinates
          .map((point) => this.toLatLon(point))
          .filter((point): point is LatLon => !!point),
      ]
    }

    if (geometry.type === 'MultiLineString') {
      return geometry.coordinates.map((line) =>
        line
          .map((point) => this.toLatLon(point))
          .filter((point): point is LatLon => !!point),
      )
    }

    return []
  }

  private toLatLon(point: number[]): LatLon | null {
    if (!Array.isArray(point) || point.length < 2) {
      return null
    }

    const lon = Number(point[0])
    const lat = Number(point[1])

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return null
    }

    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      return null
    }

    return [lat, lon]
  }

  private parseWaypointsXml(
    xml: string,
  ): Map<string, ManualRouteWaypointModel> {
    const parsed = this.parser.parse(xml)
    const result = new Map<string, ManualRouteWaypointModel>()

    this.walk(parsed, (node) => {
      const ident = this.pick(node, [
        'ident',
        'IDENT',
        'codeid',
        'CODEID',
        'txtdesig',
        'TXTDESIG',
        'name',
        'NAME',
      ])

      const lat = this.pick(node, [
        'geolat',
        'GEOLAT',
        'latitude',
        'LATITUDE',
        'lat',
        'LAT',
      ])

      const lon = this.pick(node, [
        'geolong',
        'GEOLONG',
        'longitude',
        'LONGITUDE',
        'lon',
        'LON',
        'lng',
        'LNG',
      ])

      if (!ident || lat === undefined || lon === undefined) return

      const waypoint: ManualRouteWaypointModel = {
        ident: this.normalizeIdent(String(ident)),
        latitude: this.parseNumber(lat),
        longitude: this.parseNumber(lon),
      }

      if (!waypoint.ident) return
      if (!this.isValidLatLon([waypoint.latitude, waypoint.longitude])) return

      result.set(waypoint.ident, waypoint)
    })

    return result
  }

  private parseNavaidsXml(
    xml: string,
    type: 'VOR' | 'NDB',
  ): NavaidRoutePointModel[] {
    const parsed = this.parser.parse(xml)
    const result = new Map<string, NavaidRoutePointModel>()

    this.walk(parsed, (node) => {
      const ident = this.pick(node, [
        'codeid',
        'CODEID',
        'ident',
        'IDENT',
        'txtdesig',
        'TXTDESIG',
        'name',
        'NAME',
      ])

      const lat = this.pick(node, [
        'geolat',
        'GEOLAT',
        'latitude',
        'LATITUDE',
        'lat',
        'LAT',
      ])

      const lon = this.pick(node, [
        'geolong',
        'GEOLONG',
        'longitude',
        'LONGITUDE',
        'lon',
        'LON',
        'lng',
        'LNG',
      ])

      if (!ident || lat === undefined || lon === undefined) return

      const item: NavaidRoutePointModel = {
        ident: this.normalizeIdent(String(ident)),
        latitude: this.parseNumber(lat),
        longitude: this.parseNumber(lon),
        type,
      }

      if (!item.ident) return
      if (!this.isValidLatLon([item.latitude, item.longitude])) return

      result.set(item.ident, item)
    })

    return Array.from(result.values())
  }

  private parseAirportsCsv(csv: string): Map<string, ManualRouteAirportModel> {
    const result = new Map<string, ManualRouteAirportModel>()
    const lines = csv.split(/\r?\n/).filter((line) => line.trim())

    if (lines.length < 2) {
      return result
    }

    const headers = this.splitCsvLine(lines[0])
    const idxGpsCode = headers.indexOf('gps_code')
    const idxIdent = headers.indexOf('ident')
    const idxLocalCode = headers.indexOf('local_code')
    const idxLatitude = headers.indexOf('latitude_deg')
    const idxLongitude = headers.indexOf('longitude_deg')
    const idxType = headers.indexOf('type')

    for (let i = 1; i < lines.length; i++) {
      const cols = this.splitCsvLine(lines[i])

      const gpsCode = this.normalizeIdent(cols[idxGpsCode])
      const ident = this.normalizeIdent(cols[idxIdent])
      const localCode = this.normalizeIdent(cols[idxLocalCode])
      const icao = gpsCode || ident || localCode

      const type = String(cols[idxType] ?? '')
        .trim()
        .toLowerCase()
      const latitude = this.parseNumber(cols[idxLatitude])
      const longitude = this.parseNumber(cols[idxLongitude])

      if (!icao) continue
      if (type === 'closed') continue
      if (!this.isValidLatLon([latitude, longitude])) continue

      result.set(icao, {
        ident: icao,
        latitude,
        longitude,
      })
    }

    return result
  }

  private splitCsvLine(line: string): string[] {
    const result: string[] = []
    let current = ''
    let inQuotes = false

    for (let i = 0; i < line.length; i++) {
      const char = line[i]

      if (char === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"'
          i++
        } else {
          inQuotes = !inQuotes
        }
        continue
      }

      if (char === ',' && !inQuotes) {
        result.push(current)
        current = ''
        continue
      }

      current += char
    }

    result.push(current)
    return result
  }

  private walk(
    value: unknown,
    callback: (node: Record<string, unknown>) => void,
  ) {
    if (!value || typeof value !== 'object') return

    if (Array.isArray(value)) {
      for (const item of value) {
        this.walk(item, callback)
      }
      return
    }

    const node = value as Record<string, unknown>
    callback(node)

    for (const child of Object.values(node)) {
      this.walk(child, callback)
    }
  }

  private pick(node: Record<string, unknown>, keys: string[]): unknown {
    for (const key of keys) {
      if (
        node[key] !== undefined &&
        node[key] !== null &&
        String(node[key]).trim()
      ) {
        return node[key]
      }
    }

    return undefined
  }

  private tokenizeRoute(route: string): string[] {
    return route
      .toUpperCase()
      .replace(/[,;]/g, ' ')
      .split(/\s+/)
      .map((token) => this.normalizeIdent(token))
      .filter(Boolean)
  }

  private normalizeIdent(value?: string | null): string {
    return String(value ?? '')
      .trim()
      .toUpperCase()
  }

  private isSkipToken(token?: string): boolean {
    const value = this.normalizeIdent(token)
    return value === 'DCT' || value === 'DIRECT'
  }

  private isAirwayToken(token?: string): boolean {
    const value = this.normalizeIdent(token)
    return /^[A-Z]{1,3}\d{1,4}[A-Z]?$/.test(value)
  }

  private findNearestIndex(coords: LatLon[], target: LatLon): number {
    let bestIndex = -1
    let bestDistance = Number.POSITIVE_INFINITY

    for (let i = 0; i < coords.length; i++) {
      const distance = this.distanceMeters(coords[i], target)

      if (distance < bestDistance) {
        bestDistance = distance
        bestIndex = i
      }
    }

    return bestIndex
  }

  private sliceLine(
    coords: LatLon[],
    fromIndex: number,
    toIndex: number,
  ): LatLon[] {
    if (fromIndex === toIndex) {
      return [coords[fromIndex]]
    }

    if (fromIndex < toIndex) {
      return coords.slice(fromIndex, toIndex + 1)
    }

    return coords.slice(toIndex, fromIndex + 1).reverse()
  }

  private pushCoord(coords: LatLon[], coord: LatLon) {
    if (!this.isValidLatLon(coord)) return

    const last = coords[coords.length - 1]

    if (last && this.sameCoord(last, coord)) {
      return
    }

    coords.push(coord)
  }

  private pushIdent(items: string[], ident: string) {
    const normalized = this.normalizeIdent(ident)
    if (!normalized) return

    if (items[items.length - 1] === normalized) {
      return
    }

    items.push(normalized)
  }

  private dedupeCoords(coords: LatLon[]): LatLon[] {
    const result: LatLon[] = []
    const seen = new Set<string>()

    for (const coord of coords) {
      if (!this.isValidLatLon(coord)) continue

      const key = `${coord[0].toFixed(6)},${coord[1].toFixed(6)}`
      if (seen.has(key)) continue

      seen.add(key)
      result.push(coord)
    }

    return result
  }

  private sameCoord(a: LatLon, b: LatLon): boolean {
    return Math.abs(a[0] - b[0]) < 0.000001 && Math.abs(a[1] - b[1]) < 0.000001
  }

  private isValidLatLon(coord: LatLon): boolean {
    const [lat, lon] = coord

    return (
      Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      Math.abs(lat) <= 90 &&
      Math.abs(lon) <= 180
    )
  }

  private distanceMeters(a: LatLon, b: LatLon): number {
    const R = 6371000
    const lat1 = (a[0] * Math.PI) / 180
    const lat2 = (b[0] * Math.PI) / 180
    const dLat = ((b[0] - a[0]) * Math.PI) / 180
    const dLon = ((b[1] - a[1]) * Math.PI) / 180

    const x =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2)

    const c = 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x))
    return R * c
  }

  private totalDistanceNm(coords: LatLon[]): number {
    let totalMeters = 0

    for (let i = 0; i < coords.length - 1; i++) {
      totalMeters += this.distanceMeters(coords[i], coords[i + 1])
    }

    return totalMeters / 1852
  }

  private round(value: number, decimals: number): number {
    const factor = 10 ** decimals
    return Math.round(value * factor) / factor
  }

  private parseNumber(value: unknown): number {
    if (typeof value === 'number') {
      return Number.isFinite(value) ? value : Number.NaN
    }

    const text = String(value ?? '')
      .trim()
      .replace(',', '.')
    const parsed = Number(text)

    return Number.isFinite(parsed) ? parsed : Number.NaN
  }

  private async fetchText(url: string): Promise<string> {
    if (!/^https?:\/\//i.test(url)) {
      return readFile(join(process.cwd(), url), 'utf-8')
    }

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/xml,text/xml,text/plain,*/*',
        'User-Agent': 'Mozilla/5.0 Manual Route Client',
      },
    })

    if (!response.ok) {
      throw new Error(`Erro HTTP ${response.status} em ${url}`)
    }

    return response.text()
  }

  private async fetchJson<T>(url: string): Promise<T> {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json,*/*',
        'User-Agent': 'Mozilla/5.0 Manual Route Client',
      },
    })

    if (!response.ok) {
      throw new Error(`Erro HTTP ${response.status} em ${url}`)
    }

    return response.json() as Promise<T>
  }
}
