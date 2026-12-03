import { haversineKm, type LatLon } from '../geo'
import { AirwayLevel, isVirtual, NavGraph, PathPoint, samePoint, VirtualPoint } from '../graph/nav-graph'
import { coordIcao } from './detour'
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
  via: PathPoint[]
}

type Trecho = (a: number, b: number) => PathPoint[] | null
type Custos = (a: number, alvos: number[], restante: (v: number) => number) => Map<number, number>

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
    const via = this.resolveVia(req.via ?? [], src, dst)
    const ignorar = av ? av.zonesAt([g.coord(src), g.coord(dst), ...via.map((v) => g.coord(v))]) : undefined
    if (via.some(isVirtual)) {
      const fora = via.filter(isVirtual).map((v) => v.ident)
      warnings.push(`Ponto de passagem fora da malha (${fora.join(', ')}): trechos diretos (DCT) até ele.`)
    }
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
      const trecho: Trecho = (x, y) =>
        (free ? shortestPath(g, x, y, undefined, level, allowed, dct) : search(x, y))?.path ?? null
      const custos: Custos = (x, alvos, restante) =>
        costsFrom(g, x, alvos, free ? undefined : blocked, level, allowed, dct, restante)
      const path = this.encadear(stops, trecho, custos, free ? null : warnings)
      return path ? { path } : null
    }

    const base = search(src, dst)
    if (!base) {
      const oceanica = level
        ? null
        : (this.rotaComPonte(src, dst, allowed, fb, req, warnings, via) ??
          (via.length ? this.rotaComPonte(src, dst, allowed, fb, req, warnings) : null))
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
    res.via = via.filter((v) => path.some((p) => samePoint(p, v)))
    return res
  }

  private resolveVia(points: LatLon[], src: number, dst: number): PathPoint[] {
    const out: PathPoint[] = []
    for (const p of points) {
      const n = this.graph.nearestFix(p, 150)
      if (n === null) out.push(new VirtualPoint(coordIcao(p[0], p[1]), p[0], p[1]))
      else if (n !== src && n !== dst && !out.includes(n)) out.push(n)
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
    via: PathPoint[] = [],
  ): PlannedRoute | null {
    const g = this.graph
    const pontes: string[] = []
    const trecho: Trecho = (a, b) => {
      const direto = shortestPath(g, a, b, undefined, null, allowed, this.direct)
      if (direto) return direto.path
      const ponte = pontoOceanica(g, a, b, null, allowed, fb ? (x, y) => !!fb.pathHit([x, y]) : undefined)
      if (!ponte) return null
      const ida = shortestPath(g, a, ponte.de, undefined, null, allowed, this.direct)
      const chegada = shortestPath(g, ponte.para, b, undefined, null, allowed, this.direct)
      if (!ida || !chegada) return null
      pontes.push(`${g.idents[ponte.de]} → ${g.idents[ponte.para]} (${Math.round(ponte.km / 1.852)} NM)`)
      return [...ida.path, ...chegada.path]
    }
    const custos: Custos = (a, alvos, restante) =>
      costsFrom(g, a, alvos, undefined, null, allowed, this.direct, restante)
    const path = this.encadear([src, ...via, dst], trecho, custos, via.length ? warnings : null)
    if (!path) return null

    if (pontes.length) {
      warnings.push(
        `O banco de navegação não tem aerovia ligando as duas regiões: trecho direto ${pontes.join(', ')} ` +
          'sobre o oceano. Confira a rota oceânica publicada; SID, STAR e desvio de NOTAM não foram aplicados.',
      )
    }
    const final = dedupe(path)
    const res = this.result(final, src, dst, null, null, null, null, req, warnings)
    res.via = via.filter((v) => final.some((p) => samePoint(p, v)))
    return res
  }

  private encadear(stops: PathPoint[], trecho: Trecho, custos: Custos, warnings: string[] | null): PathPoint[] | null {
    const g = this.graph
    const path: PathPoint[] = [stops[0]]
    for (let k = 0; k + 1 < stops.length; k++) {
      const a = stops[k]
      const b = stops[k + 1]
      let parte: PathPoint[] | null
      if (!isVirtual(a) && !isVirtual(b)) {
        parte = trecho(a, b)
      } else if (!isVirtual(a) && isVirtual(b)) {
        const saida = this.portaMalha(a, b, custos)
        const ate = saida === null ? null : saida === a ? [a] : trecho(a, saida)
        parte = ate ? [...ate, b] : null
      } else if (isVirtual(a) && !isVirtual(b)) {
        const entrada = this.portaMalha(b, a, custos)
        const desde = entrada === null ? null : entrada === b ? [b] : trecho(entrada, b)
        parte = desde ? [a, ...desde] : null
      } else {
        parte = [a, b]
      }
      if (!parte) {
        warnings?.push(`Sem rota até o ponto de passagem ${g.ident(b)}.`)
        return null
      }
      path.push(...parte.slice(1))
    }
    return dedupe(path)
  }

  private portaMalha(n: number, v: VirtualPoint, custos: Custos): number | null {
    const g = this.graph
    for (const raio of [500, 1500, 4000, 9000]) {
      const dLat = raio / 111.2
      const dLon = Math.min(180, dLat / Math.max(Math.cos((v.lat * Math.PI) / 180), 0.05))
      const alvos: number[] = []
      for (const i of g.nodesInBbox(v.lat - dLat, v.lon - dLon, v.lat + dLat, v.lon + dLon)) {
        if (g.kinds[i] === 'W' && g.adj[i].length) alvos.push(i)
      }
      if (!alvos.length) continue
      const ateV = (i: number) => haversineKm(g.lats[i], g.lons[i], v.lat, v.lon)
      const dist = custos(n, alvos, ateV)
      let best: number | null = null
      let bestKm = Infinity
      for (const [i, km] of dist) {
        const total = km + ateV(i)
        if (total < bestKm) {
          best = i
          bestKm = total
        }
      }
      if (best !== null) return best
    }
    return null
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
