import {
  BadRequestException, Body, Controller, Get, HttpException, NotFoundException, Param, ParseFloatPipe, Post, Query,
} from '@nestjs/common'
import { NavDataService } from '../data/nav-data.service'
import type { AirwayLevel, NavGraph } from '../graph/nav-graph'
import { SID, STAR } from '../routing/procedures'
import { RoutePlanner } from '../routing/planner'
import type { RouteOut } from './contract'
import { AvoidFirsService } from './avoid-firs.service'
import { NotamZonesService } from './notam-zones.service'
import { AreaOperacionalService } from '../../service/area-operacional.service'
import { ManualAreaService } from '../../service/manual-area.service'
import { AnnotateDto, RouteDto } from './planner.dto'
import { NavRequestError, procedureOut, RouteEngine } from './route-engine'
import { RouteWorkerService } from './route-worker.service'

const MAX_EDGES = 40_000
const MAX_FIXES = 4_000
const KIND: Record<string, string> = { SID, STAR }

function parseLevel(level?: string): AirwayLevel | null {
  if (!level) return null
  if (level === 'H' || level === 'L') return level
  throw new BadRequestException('level deve ser H ou L')
}

function airportOut(g: NavGraph, node: number) {
  const icao = g.idents[node]
  return { icao, lat: g.lats[node], lon: g.lons[node], procedures: g.procedures.get(icao)?.length ?? 0 }
}

function httpError(e: unknown): unknown {
  if (e instanceof NavRequestError) {
    return new HttpException({ message: e.message, index: e.index }, e.status)
  }
  return e
}

@Controller('nav')
export class PlannerController {
  private readonly engines = new Map<NavGraph, RouteEngine>()

  constructor(
    private readonly navData: NavDataService,
    private readonly worker: RouteWorkerService,
    private readonly zones: NotamZonesService,
    private readonly avoidFirs: AvoidFirsService,
    private readonly areasOperacionais: AreaOperacionalService,
    private readonly areasManuais: ManualAreaService,
  ) {}

  @Get('sources')
  sources() {
    return this.navData.list()
  }

  @Get('airports')
  searchAirports(@Query('q') q?: string, @Query('limit') limit?: string, @Query('source') source?: string) {
    if (!q?.trim()) throw new BadRequestException('Informe q')
    const { graph } = this.navData.resolve(source)
    const max = Math.min(Math.max(Number(limit) || 8, 1), 50)
    return graph.searchAirports(q, max).map((i) => airportOut(graph, i))
  }

  @Get('airports/:icao')
  airport(@Param('icao') icao: string, @Query('source') source?: string) {
    const { graph } = this.navData.resolve(source)
    const code = icao.toUpperCase()
    const node = graph.byIcao.get(code)
    if (node === undefined) throw new NotFoundException(`${code} não está no banco.`)
    const runways = (graph.runways.get(code) ?? []).map((r) => ({
      ident: r.ident,
      bearing: r.bearing,
      length_ft: r.lengthFt,
      elevation_ft: r.elevationFt,
    }))
    return { ...airportOut(graph, node), runways }
  }

  @Get('airports/:icao/procedures')
  procedures(
    @Param('icao') icao: string,
    @Query('kind') kind: string,
    @Query('runway') runway?: string,
    @Query('source') source?: string,
  ) {
    if (!KIND[kind]) throw new BadRequestException('kind deve ser SID ou STAR')
    const { graph } = this.navData.resolve(source)
    return new RoutePlanner(graph).options(icao, KIND[kind], runway).map(procedureOut)
  }

  @Get('network')
  network(
    @Query('south', ParseFloatPipe) south: number,
    @Query('west', ParseFloatPipe) west: number,
    @Query('north', ParseFloatPipe) north: number,
    @Query('east', ParseFloatPipe) east: number,
    @Query('fixes') fixes?: string,
    @Query('level') level?: string,
    @Query('source') source?: string,
  ) {
    const { graph: g } = this.navData.resolve(source)
    const edges: [number, number, number, number][] = []
    let truncated = false
    for (const [a, b] of g.edgesInBbox(south, west, north, east, parseLevel(level))) {
      if (edges.length >= MAX_EDGES) {
        truncated = true
        break
      }
      edges.push([g.lats[a], g.lons[a], g.lats[b], g.lons[b]])
    }
    const outFixes: [string, number, number][] = []
    if (fixes === 'true') {
      for (const i of g.nodesInBbox(south, west, north, east)) {
        if (g.kinds[i] === 'A') continue
        if (outFixes.length >= MAX_FIXES) {
          truncated = true
          break
        }
        outFixes.push([g.idents[i], g.lats[i], g.lons[i]])
      }
    }
    return { edges, fixes: outFixes, truncated }
  }

  @Post('route')
  async route(@Body() body: RouteDto): Promise<RouteOut> {
    const { source, ...request } = body
    const { id } = this.navData.resolve(source)
    const kinds = new Set(Array.isArray(request.avoid_kinds) ? request.avoid_kinds : ['NOTAM', 'MANUAL'])
    const avoid = request.avoid_notams !== false && kinds.has('NOTAM')
    const firs = await this.avoidFirs.zones(request.avoid_firs)
    const atual = avoid ? await this.zones.current() : { zones: [], warning: null }
    const warning = atual.warning
    const escolhidos = Array.isArray(request.avoid_notam_ids) ? new Set(request.avoid_notam_ids) : null
    const zones = [
      ...(escolhidos ? atual.zones.filter((zone) => escolhidos.has(zone.id)) : atual.zones),
      ...(kinds.has('MANUAL') ? await this.areasOperacionais.zonas() : []),
      ...(kinds.has('MANUAL') ? await this.areasManuais.zonas() : []),
    ]
    try {
      const out = await this.worker.plan(id, { ...request, avoid_notams: true }, zones.map((z) => ({ id: z.id, polygon: z.polygon })), firs)
      const avoid_zones = out.avoidance_applied ? zonesNearRoute(out.points, zones) : []
      return { ...out, avoid_zones, warnings: warning ? [...out.warnings, warning] : out.warnings }
    } catch (e) {
      throw httpError(e)
    }
  }

  @Post('route/annotate')
  async annotate(@Body() body: AnnotateDto) {
    const { graph } = this.navData.resolve(body.source)
    const firs = await this.avoidFirs.zones(body.avoid_firs)
    let engine = this.engines.get(graph)
    if (!engine) {
      engine = new RouteEngine(graph)
      this.engines.set(graph, engine)
    }
    try {
      return engine.annotate(body.points, body.level, firs)
    } catch (e) {
      throw httpError(e)
    }
  }

  @Get('notams')
  async notams() {
    const { zones } = await this.zones.current()
    return zones.map((z) => ({ number: z.number, fir: z.fir, text: z.text, polygon: z.polygon }))
  }
}

const CORRIDOR_DEG = 0.5

export function zonesNearRoute(
  points: { lat: number; lon: number }[],
  zones: { id: string; polygon: [number, number][] }[],
): { id: string; polygon: [number, number][] }[] {
  if (points.length === 0) return []

  const lats = points.map((p) => p.lat)
  const lons = points.map((p) => p.lon)
  const box = {
    s: Math.min(...lats) - CORRIDOR_DEG,
    n: Math.max(...lats) + CORRIDOR_DEG,
    w: Math.min(...lons) - CORRIDOR_DEG,
    e: Math.max(...lons) + CORRIDOR_DEG,
  }

  return zones
    .filter((zone) =>
      zone.polygon.some(([lat, lon]) => lat >= box.s && lat <= box.n && lon >= box.w && lon <= box.e),
    )
    .map((zone) => ({ id: zone.id, polygon: zone.polygon }))
}
