import { roundHalfEven } from '../geo'
import { AirwayLevel, isVirtual, NavGraph, PathPoint, VirtualPoint } from '../graph/nav-graph'
import { Avoidance, AvoidZone, ForbiddenAreas } from '../routing/avoidance'
import { PlanningError, RoutePlanner } from '../routing/planner'
import { DirectOptions, directFromEnv } from '../routing/astar'
import { ProcedureOption } from '../routing/procedures'
import { AnnotateOut, PointOut, PointRef, ProcedureOut, RouteIn, RouteLegOut, RouteOut, ZoneIn } from './contract'

export class NavRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly index: number | null = null,
  ) {
    super(message)
  }
}

export function procedureOut(o: ProcedureOption): ProcedureOut {
  return {
    key: o.key,
    name: o.name,
    transition: o.entry.transition,
    label: o.label,
    runway_transitions: o.runwayTransitions.map((t) => t.transition),
  }
}

export class RouteEngine {
  readonly planner: RoutePlanner
  private zonesKey = ''
  private avoidance: Avoidance | null = null
  private forbiddenKey = ''
  private forbidden: ForbiddenAreas | null = null

  constructor(
    readonly graph: NavGraph,
    direct: DirectOptions | undefined = directFromEnv(),
  ) {
    this.planner = new RoutePlanner(graph, direct)
  }

  route(body: RouteIn, zones: ZoneIn[] = [], firs: ZoneIn[] = []): RouteOut {
    const edited = body.edited
      ? { path: this.resolveRefs(body.edited.path), fallback: body.edited.fallback }
      : null
    let res
    try {
      res = this.planner.plan(
        {
          origin: body.origin,
          destination: body.destination,
          runwayDep: body.runway_dep,
          runwayArr: body.runway_arr,
          sid: body.sid,
          star: body.star,
          edited,
          level: body.level,
          via: (body.via ?? []).map((p) => [p.lat, p.lon] as [number, number]),
        },
        body.avoid_notams === false ? null : this.avoidanceFor(zones),
        this.forbiddenFor(firs),
      )
    } catch (e) {
      if (e instanceof PlanningError) throw new NavRequestError(422, e.message)
      throw e
    }

    const chosen = (opt: ProcedureOption | null, chain: PathPoint[]) =>
      opt ? { ...procedureOut(opt), chain: chain.map((p) => this.toPoint(p)) } : null

    return {
      points: res.points.map((p) => this.toPoint(p, res.altitudes)),
      legs: this.toLegs(res.points, body.level),
      km: roundHalfEven(res.km, 1),
      direct_km: roundHalfEven(res.directKm, 1),
      sid: chosen(res.sid, res.sidChain),
      star: chosen(res.star, res.starChain),
      avoidance_applied: res.avoidanceApplied,
      warnings: res.warnings,
      via_points: res.via.map((v) => this.toPoint(v)),
    }
  }

  annotate(points: PointRef[], level?: AirwayLevel | null, firs: ZoneIn[] = []): AnnotateOut {
    const path = this.resolveRefs(points)
    this.rejectForbidden(path, firs)
    return {
      points: path.map((p) => this.toPoint(p)),
      legs: this.toLegs(path, level),
      km: roundHalfEven(this.graph.pathKm(path), 1),
    }
  }

  private avoidanceFor(zones: ZoneIn[]): Avoidance | null {
    if (!zones.length) return null
    const key = JSON.stringify(zones)
    if (key !== this.zonesKey) {
      this.avoidance = new Avoidance(this.graph, zones.map((z) => new AvoidZone(z.id, z.polygon)))
      this.zonesKey = key
    }
    return this.avoidance
  }

  private forbiddenFor(firs: ZoneIn[]): ForbiddenAreas | null {
    if (!firs.length) return null
    const key = JSON.stringify(firs)
    if (key !== this.forbiddenKey) {
      this.forbidden = new ForbiddenAreas(this.graph, firs.map((z) => new AvoidZone(z.id, z.polygon)))
      this.forbiddenKey = key
    }
    return this.forbidden
  }

  private rejectForbidden(path: PathPoint[], firs: ZoneIn[]) {
    const forbidden = this.forbiddenFor(firs)
    if (!forbidden) return
    for (let k = 0; k + 1 < path.length; k++) {
      const zone = forbidden.segmentHit(this.graph.coord(path[k]), this.graph.coord(path[k + 1]))
      if (zone) {
        const leg = `${this.graph.ident(path[k])} → ${this.graph.ident(path[k + 1])}`
        throw new NavRequestError(422, `A perna ${leg} entra na FIR ${zone.id}, que a rota deve evitar.`, k + 1)
      }
    }
  }

  private toPoint(p: PathPoint, altitudes?: Map<number, [number, string]>): PointOut {
    const g = this.graph
    const [lat, lon] = g.coord(p)
    const alt = altitudes && !isVirtual(p) ? altitudes.get(p) : undefined
    return {
      id: isVirtual(p) ? null : p,
      ident: g.ident(p),
      lat,
      lon,
      kind: g.kind(p),
      altitude: alt ? { ft: alt[0], desc: alt[1] } : null,
    }
  }

  private toLegs(path: PathPoint[], level?: AirwayLevel | null): RouteLegOut[] {
    const legs: RouteLegOut[] = []
    for (let k = 0; k + 1 < path.length; k++) {
      legs.push({
        airway: this.graph.airwayBetween(path[k], path[k + 1], level),
        km: roundHalfEven(this.graph.distanceKm(path[k], path[k + 1]), 1),
      })
    }
    return legs
  }

  private resolveRefs(refs: PointRef[]): PathPoint[] {
    const g = this.graph
    const out: PathPoint[] = []
    const last = refs.length - 1
    refs.forEach((r, k) => {
      const inner = k > 0 && k < last
      if (r.id !== null && r.id !== undefined) {
        if (r.id < 0 || r.id >= g.size) throw new NavRequestError(422, `id ${r.id} fora do grafo.`, k)
        if (inner && g.kinds[r.id] === 'A') {
          throw new NavRequestError(422, `${g.idents[r.id]} é aeródromo, não fixo de rota.`, k)
        }
        out.push(r.id)
      } else if (r.lat !== null && r.lat !== undefined && r.lon !== null && r.lon !== undefined) {
        out.push(new VirtualPoint(r.ident || `PT${k}`, r.lat, r.lon))
      } else if (r.ident) {
        const ident = r.ident.trim().toUpperCase()
        const node = g.resolveIdent(ident, out.length ? g.coord(out[out.length - 1]) : null, inner)
        if (node === null) {
          if (inner && g.resolveIdent(ident) !== null) {
            throw new NavRequestError(422, `${ident} é aeródromo, não fixo de rota.`, k)
          }
          throw new NavRequestError(422, `"${ident}" não está no banco.`, k)
        }
        out.push(node)
      } else {
        throw new NavRequestError(422, 'ponto sem id, coordenada ou ident.', k)
      }
    })
    return out
  }
}
