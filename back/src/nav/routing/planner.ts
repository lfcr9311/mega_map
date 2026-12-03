import type { LatLon } from '../geo'
import { AirwayLevel, isVirtual, NavGraph, PathPoint, samePoint } from '../graph/nav-graph'
import { costsFrom, DirectOptions, EdgeFilter, shortestPath } from './astar'
import { Avoidance, ForbiddenAreas, VirtualNamer } from './avoidance'
import { pontoOceanica } from './ocean-bridge'
import { filterByRunway, findOption, ProcedureOption, procedureOptions, SID, STAR } from './procedures'

export const AUTO = 'auto'
const LEVEL_NAME: Record<string, string> = { H: ' de alta', L: ' de baixa' }

export class PlanningError extends Error {}

export interface EditedCore {
  path: PathPoint[]
  fallback: [number, number]
}

export interface RouteRequest {
  origin: string
  destination: string
  runwayDep?: string | null
  runwayArr?: string | null
  sid?: string | null
  star?: string | null
  edited?: EditedCore | null
  level?: AirwayLevel | null
  via?: LatLon[]
}

export interface PlannedRoute {
  points: PathPoint[]
  sid: ProcedureOption | null
  star: ProcedureOption | null
  sidChain: PathPoint[]
  starChain: PathPoint[]
  altitudes: Map<number, [number, string]>
  km: number
  directKm: number
  avoidanceApplied: boolean
  warnings: string[]
  via: number[]
}

const dedupe = (path: PathPoint[]) => path.filter((p, k) => k === 0 || !samePoint(p, path[k - 1]))

function compose(src: number, sid: number[] | null, mid: PathPoint[], star: number[] | null, dst: number) {
  const path: PathPoint[] = [src]
  if (sid) path.push(...sid.slice(0, -1))
  path.push(...mid)
  if (star) path.push(...star.slice(1))
  path.push(dst)
  return dedupe(path)
}

const both = (a?: EdgeFilter, b?: EdgeFilter): EdgeFilter | undefined =>
  a && b ? (u, v) => a(u, v) && b(u, v) : (a ?? b)

export class RoutePlanner {
  constructor(
    readonly graph: NavGraph,
    readonly direct?: DirectOptions,
  ) {}

  airport(icao: string): number {
    const code = icao.trim().toUpperCase()
    const node = this.graph.byIcao.get(code)
    if (node === undefined) throw new PlanningError(`"${code}" não está no banco. Use o código ICAO.`)
    return node
  }

  options(icao: string, kind: string, runway?: string | null): ProcedureOption[] {
    return filterByRunway(procedureOptions(this.graph, icao.toUpperCase(), kind), runway)
  }

  plan(req: RouteRequest, avoidance?: Avoidance | null, forbidden?: ForbiddenAreas | null): PlannedRoute {
    const g = this.graph
    const warnings: string[] = []
    const src = this.airport(req.origin)
    const dst = this.airport(req.destination)
    if (src === dst) throw new PlanningError('Origem e destino são o mesmo aeródromo.')
    const av = avoidance?.active ? avoidance : null
    const via = this.resolveVia(req.via ?? [], src, dst, warnings)
    const ignorar = av ? av.zonesAt([g.coord(src), g.coord(dst), ...via.map((v) => g.coord(v))]) : undefined
    const blocked = av && ignorar ? av.blockedExcept(ignorar) : new Set<number>()
    const level = req.level
    const fb = forbidden?.active ? forbidden : null
    const allowed = fb?.edgeAllowed

    if (fb) {
      for (const airport of [src, dst]) {
        const zone = fb.zoneAt(g.coord(airport))
        if (zone) throw new PlanningError(`${g.idents[airport]} fica dentro da FIR ${zone.id}, que a rota deve evitar.`)
      }
    }

    const dct = this.direct
    const hard = av && ignorar ? both(allowed, av.hardFilter(ignorar)) : allowed
    const search = (a: number, b: number) =>
      (av ? shortestPath(g, a, b, blocked, level, hard, dct) : null) ?? shortestPath(g, a, b, blocked, level, allowed, dct)
    const chain = (a: number, b: number, free: boolean): { path: PathPoint[] } | null => {
      const stops = [a, ...via.filter((v) => v !== a && v !== b), b]
      const path: PathPoint[] = [a]
      for (let k = 0; k + 1 < stops.length; k++) {
        const r = free
          ? shortestPath(g, stops[k], stops[k + 1], undefined, level, allowed, dct)
          : search(stops[k], stops[k + 1])
        if (!r) {
          if (!free) warnings.push(`Sem rota até o ponto de passagem ${g.idents[stops[k + 1]]}.`)
          return null
        }
        path.push(...r.path.slice(1))
      }
      return { path: dedupe(path) }
    }

    const base = search(src, dst)
    if (!base) {
      const oceanica = level ? null : this.rotaComPonte(src, dst, allowed, fb, req, warnings)
      if (oceanica) return oceanica
      const avoiding = fb ? ` evitando ${fb.ids.join(', ')}` : ''
      throw new PlanningError(
        `Sem rota por aerovias${LEVEL_NAME[level ?? ''] ?? ''} entre ${g.idents[src]} e ${g.idents[dst]}${avoiding}.`,
      )
    }

    let [sid, star] = this.chooseProcedures(req, src, dst, blocked, warnings, fb)
    let sidChain = sid ? sid.chain(req.runwayDep) : null
    let starChain = star ? star.chain(req.runwayArr) : null
    const a = sidChain ? sidChain[sidChain.length - 1] : src
    const b = starChain ? starChain[0] : dst

    let mid: PathPoint[] | null = req.edited ? RoutePlanner.extractCore(req.edited, a, b) : null
    if (mid && fb?.pathHit(compose(src, sidChain, mid, starChain, dst))) {
      warnings.push('A rota editada entrava em FIR a evitar: edições descartadas.')
      mid = null
    }
    let applied = false
    if (!mid) {
      const leg = via.length ? chain(a, b, false) : search(a, b)
      if (!leg) {
        warnings.push('Sem rota en-route entre os procedimentos escolhidos; mantida a rota base.')
        return this.result(base.path, src, dst, sid, star, sidChain, starChain, req, warnings)
      }
      mid = leg.path
      if (av) {
        const livre = via.length ? chain(a, b, true) : shortestPath(g, a, b, undefined, level, allowed, dct)
        applied = !!livre && av.pathCrosses(livre.path, ignorar)
      }
    }

    let path = compose(src, sidChain, mid, starChain, dst)

    if (av && av.pathCrosses(path, ignorar)) {
      const namer = new VirtualNamer()
      let newPath: PathPoint[] | null = null
      let clear = av.clearRoute(av.stripInterior(mid, ignorar), namer, ignorar)
      if (clear) {
        const cand = compose(src, sidChain, clear, starChain, dst)
        if (!av.pathCrosses(cand, ignorar) && !fb?.pathHit(cand)) newPath = cand
      }
      if (!newPath && !via.length) {
        const direct = shortestPath(g, src, dst, blocked, level, allowed, dct)
        if (direct) {
          clear = av.clearRoute(av.stripInterior(direct.path, ignorar), namer, ignorar)
          if (clear && !av.pathCrosses(clear, ignorar) && !fb?.pathHit(clear)) {
            newPath = clear
            if (sid || star) warnings.push('SID/STAR cruzam área restrita: procedimentos removidos.')
            sid = star = null
            sidChain = starChain = null
          }
        }
      }
      if (newPath) {
        path = newPath
        applied = true
      } else {
        warnings.push('Não foi possível encontrar desvio livre das áreas restritas.')
      }
    }

    const hit = fb?.pathHit(path)
    if (hit) throw new PlanningError(`Não foi possível montar uma rota fora da FIR ${hit.id}.`)

    const res = this.result(path, src, dst, sid, star, sidChain, starChain, req, warnings)
    res.avoidanceApplied = applied
    res.via = via.filter((v) => path.some((p) => !isVirtual(p) && p === v))
    return res
  }

  private resolveVia(points: LatLon[], src: number, dst: number, warnings: string[]): number[] {
    const out: number[] = []
    for (const p of points) {
      const n = this.graph.nearestFix(p)
      if (n === null) {
        warnings.push(`Nenhum fixo perto de ${p[0].toFixed(2)}, ${p[1].toFixed(2)}: ponto de passagem ignorado.`)
      } else if (n !== src && n !== dst && !out.includes(n)) {
        out.push(n)
      }
    }
    return out
  }

  private rotaComPonte(
    src: number,
    dst: number,
    allowed: ((u: number, v: number) => boolean) | undefined,
    fb: ForbiddenAreas | null,
    req: RouteRequest,
    warnings: string[],
  ): PlannedRoute | null {
    const g = this.graph
    const ponte = pontoOceanica(g, src, dst, null, allowed, fb ? (a, b) => !!fb.pathHit([a, b]) : undefined)
    if (!ponte) return null

    const ida = shortestPath(g, src, ponte.de, undefined, null, allowed)
    const chegada = shortestPath(g, ponte.para, dst, undefined, null, allowed)
    if (!ida || !chegada) return null

    const nm = Math.round(ponte.km / 1.852)
    warnings.push(
      `O banco de navegação não tem aerovia ligando as duas regiões: trecho direto ${g.idents[ponte.de]} → ` +
        `${g.idents[ponte.para]} (${nm} NM) sobre o oceano. Confira a rota oceânica publicada; SID, STAR e ` +
        'desvio de NOTAM não foram aplicados.',
    )
    return this.result(dedupe([...ida.path, ...chegada.path]), src, dst, null, null, null, null, req, warnings)
  }

  private result(
    path: PathPoint[],
    src: number,
    dst: number,
    sid: ProcedureOption | null,
    star: ProcedureOption | null,
    sidChain: number[] | null,
    starChain: number[] | null,
    req: RouteRequest,
    warnings: string[],
  ): PlannedRoute {
    const altitudes = new Map<number, [number, string]>()
    if (sid) for (const [k, v] of sid.altitudeConstraints(req.runwayDep)) altitudes.set(k, v)
    if (star) for (const [k, v] of star.altitudeConstraints(req.runwayArr)) altitudes.set(k, v)
    return {
      points: path,
      sid,
      star,
      sidChain: sidChain ? [src, ...sidChain] : [],
      starChain: starChain ? [...starChain, dst] : [],
      altitudes,
      km: this.graph.pathKm(path),
      directKm: this.graph.distanceKm(src, dst),
      avoidanceApplied: false,
      warnings,
      via: [],
    }
  }

  private chooseProcedures(
    req: RouteRequest,
    src: number,
    dst: number,
    blocked: ReadonlySet<number>,
    warnings: string[],
    fb: ForbiddenAreas | null,
  ): [ProcedureOption | null, ProcedureOption | null] {
    const g = this.graph
    const leavesFir = (o: ProcedureOption, kind: string, runway: string | null | undefined) =>
      !fb?.pathHit(kind === SID ? [src, ...o.chain(runway)] : [...o.chain(runway), dst])
    const candidates = (
      value: string | null | undefined,
      icao: string,
      kind: string,
      runway: string | null | undefined,
      label: string,
    ): (ProcedureOption | null)[] => {
      if (!value) return [null]
      if (value === AUTO) {
        const opts = this.options(icao, kind, runway)
        if (!opts.length) {
          warnings.push(`Nenhuma ${label} de ${icao}${runway ? ` para RW${runway}` : ''}.`)
          return [null]
        }
        const usable = opts.filter((o) => leavesFir(o, kind, runway))
        if (!usable.length) {
          warnings.push(`Toda ${label} de ${icao} entra em FIR a evitar: rota sem ${label}.`)
          return [null]
        }
        return usable
      }
      const opt = findOption(this.options(icao, kind), value)
      if (!opt) throw new PlanningError(`${label} ${value} não existe em ${icao}.`)
      if (!leavesFir(opt, kind, runway)) {
        warnings.push(`${label} ${value} entra em FIR a evitar: procedimento removido.`)
        return [null]
      }
      return [opt]
    }

    const sCands = candidates(req.sid, g.idents[src], SID, req.runwayDep, 'SID')
    const tCands = candidates(req.star, g.idents[dst], STAR, req.runwayArr, 'STAR')
    if (sCands.length === 1 && tCands.length === 1) return [sCands[0], tCands[0]]

    const sChains = sCands.map((o) => (o ? o.chain(req.runwayDep) : null))
    const tChains = tCands.map((o) => (o ? o.chain(req.runwayArr) : null))
    const exits = new Set(sChains.map((c) => (c ? c[c.length - 1] : src)))
    const entries = new Set(tChains.map((c) => (c ? c[0] : dst)))
    const dist = new Map([...exits].map((a) => [a, costsFrom(g, a, entries, blocked, req.level, fb?.edgeAllowed, this.direct)]))

    let best: [ProcedureOption | null, ProcedureOption | null] = [null, null]
    let bestKm = Infinity
    sCands.forEach((so, i) => {
      const sc = sChains[i]
      tCands.forEach((to, j) => {
        const tc = tChains[j]
        const a = sc ? sc[sc.length - 1] : src
        const b = tc ? tc[0] : dst
        const enroute = dist.get(a)!.get(b)
        if (enroute === undefined) return
        const km = enroute + (sc ? g.pathKm(sc) : 0) + (tc ? g.pathKm(tc) : 0)
        if (km < bestKm) {
          best = [so, to]
          bestKm = km
        }
      })
    })
    if (bestKm === Infinity) warnings.push('Nenhuma combinação SID/STAR conecta à malha de aerovias.')
    return best
  }

  private static extractCore(edited: EditedCore, a: number, b: number): PathPoint[] {
    const p = edited.path
    const i = p.findIndex((x) => !isVirtual(x) && x === a)
    let j = -1
    for (let k = p.length - 1; k >= 0; k--) {
      if (!isVirtual(p[k]) && p[k] === b) {
        j = k
        break
      }
    }
    if (i < 0 || j < 0 || i > j) {
      const [s, e] = edited.fallback
      return p.slice(Math.max(1, s), Math.max(1, e))
    }
    return p.slice(i, j + 1)
  }
}
