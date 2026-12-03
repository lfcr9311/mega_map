import {
  bounds, centroid, LatLon, maxRadius, planarDistance, pointInPolygon, segmentIntersectsPolygon,
} from '../geo'
import { NavGraph, PathPoint, VirtualPoint } from '../graph/nav-graph'
import type { EdgeFilter } from './astar'

const MAX_ESCAPE_ITERATIONS = 30
const CELL_DEG = 2

export class AvoidZone {
  readonly bbox: [number, number, number, number]

  constructor(
    readonly id: string,
    readonly polygon: LatLon[],
  ) {
    this.bbox = bounds(polygon)
  }

  contains(p: LatLon): boolean {
    const [la0, la1, lo0, lo1] = this.bbox
    return la0 <= p[0] && p[0] <= la1 && lo0 <= p[1] && p[1] <= lo1 && pointInPolygon(p, this.polygon)
  }
}

export class ZoneIndex {
  private readonly cells = new Map<string, AvoidZone[]>()

  constructor(readonly zones: AvoidZone[]) {
    for (const z of zones) {
      const [la0, la1, lo0, lo1] = z.bbox
      for (let r = Math.floor(la0 / CELL_DEG); r <= Math.floor(la1 / CELL_DEG); r++) {
        for (let c = Math.floor(lo0 / CELL_DEG); c <= Math.floor(lo1 / CELL_DEG); c++) {
          const key = `${r},${c}`
          const list = this.cells.get(key)
          if (list) list.push(z)
          else this.cells.set(key, [z])
        }
      }
    }
  }

  hit(a: LatLon, b: LatLon, ignore?: ReadonlySet<AvoidZone>): AvoidZone | null {
    const south = Math.min(a[0], b[0])
    const north = Math.max(a[0], b[0])
    const west = Math.min(a[1], b[1])
    const east = Math.max(a[1], b[1])
    const seen = new Set<AvoidZone>()
    for (let r = Math.floor(south / CELL_DEG); r <= Math.floor(north / CELL_DEG); r++) {
      for (let c = Math.floor(west / CELL_DEG); c <= Math.floor(east / CELL_DEG); c++) {
        for (const z of this.cells.get(`${r},${c}`) ?? []) {
          if (seen.has(z) || ignore?.has(z)) continue
          seen.add(z)
          const [la0, la1, lo0, lo1] = z.bbox
          if (north < la0 || south > la1 || east < lo0 || west > lo1) continue
          if (segmentIntersectsPolygon(a, b, z.polygon)) return z
        }
      }
    }
    return null
  }
}

export class VirtualNamer {
  private n = 0

  next(): string {
    const label = `WPT${String.fromCharCode(65 + (this.n % 26))}${this.n + 1}`
    this.n += 1
    return label
  }
}

export class Avoidance {
  readonly blocked: ReadonlySet<number>
  private readonly index: ZoneIndex

  constructor(
    private readonly graph: NavGraph,
    readonly zones: AvoidZone[],
  ) {
    const blocked = new Set<number>()
    for (const z of zones) {
      for (const i of graph.nodesInBbox(z.bbox[0], z.bbox[2], z.bbox[1], z.bbox[3])) {
        if (z.contains([graph.lats[i], graph.lons[i]])) blocked.add(i)
      }
    }
    this.blocked = blocked
    this.index = new ZoneIndex(zones)
  }

  get active() {
    return this.zones.length > 0
  }

  segmentHit(a: LatLon, b: LatLon, ignore?: ReadonlySet<AvoidZone>): AvoidZone | null {
    return this.index.hit(a, b, ignore)
  }

  zonesAt(points: LatLon[]): Set<AvoidZone> {
    return new Set(this.zones.filter((z) => points.some((p) => z.contains(p))))
  }

  hardFilter(ignore: ReadonlySet<AvoidZone>): EdgeFilter {
    const cache = new Map<number, boolean>()
    const g = this.graph
    return (u, v) => {
      const key = u < v ? u * g.size + v : v * g.size + u
      let allowed = cache.get(key)
      if (allowed === undefined) {
        allowed = !this.index.hit(g.coord(u), g.coord(v), ignore)
        cache.set(key, allowed)
      }
      return allowed
    }
  }

  pathCrosses(path: PathPoint[], ignore?: ReadonlySet<AvoidZone>): boolean {
    for (let k = 0; k + 1 < path.length; k++) {
      if (this.segmentHit(this.graph.coord(path[k]), this.graph.coord(path[k + 1]), ignore)) return true
    }
    return false
  }

  stripInterior(path: PathPoint[], ignore?: ReadonlySet<AvoidZone>): PathPoint[] {
    const last = path.length - 1
    return path.filter(
      (p, k) =>
        k === 0 || k === last || !this.zones.some((z) => !ignore?.has(z) && z.contains(this.graph.coord(p))),
    )
  }

  blockedExcept(ignore: ReadonlySet<AvoidZone>): ReadonlySet<number> {
    if (!ignore.size) return this.blocked
    const g = this.graph
    const out = new Set<number>()
    for (const i of this.blocked) {
      const p: LatLon = [g.lats[i], g.lons[i]]
      if (this.zones.some((z) => !ignore.has(z) && z.contains(p))) out.add(i)
    }
    return out
  }

  bestEscape(a: LatLon, b: LatLon, zone: AvoidZone, ignore?: ReadonlySet<AvoidZone>): LatLon | null {
    const cent = centroid(zone.polygon)
    const raio = maxRadius(zone.polygon, cent)
    const cands: LatLon[] = []
    for (const [vlat, vlon] of zone.polygon) {
      const dx = vlat - cent[0]
      const dy = vlon - cent[1]
      const ln = Math.hypot(dx, dy) || 1e-9
      for (const extra of [0.15, 0.35, 0.6]) {
        cands.push([cent[0] + (dx / ln) * (ln + raio * extra), cent[1] + (dy / ln) * (ln + raio * extra)])
      }
    }

    const mid: LatLon = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    const dlat = b[0] - a[0]
    const dlon = b[1] - a[1]
    const plen = Math.hypot(dlat, dlon) || 1e-9
    const perp: LatLon = [-dlon / plen, dlat / plen]
    for (const sign of [1, -1]) {
      for (const mult of [1, 1.5, 2, 3, 4]) {
        const off = raio * mult * sign
        cands.push([mid[0] + perp[0] * off, mid[1] + perp[1] * off])
      }
    }

    let best: LatLon | null = null
    let bestCost = Infinity
    for (const c of cands) {
      if (pointInPolygon(c, zone.polygon)) continue
      if (this.segmentHit(a, c, ignore) || this.segmentHit(c, b, ignore)) continue
      const cost = planarDistance(a, c) + planarDistance(c, b)
      if (cost < bestCost) {
        best = c
        bestCost = cost
      }
    }
    return best
  }

  clearRoute(path: PathPoint[], namer: VirtualNamer, ignore?: ReadonlySet<AvoidZone>): PathPoint[] | null {
    const pts = [...path]
    const c = (p: PathPoint) => this.graph.coord(p)
    for (let it = 0; it < MAX_ESCAPE_ITERATIONS; it++) {
      let hitK = -1
      let hitZone: AvoidZone | null = null
      for (let k = 0; k + 1 < pts.length; k++) {
        const z = this.segmentHit(c(pts[k]), c(pts[k + 1]), ignore)
        if (z) {
          hitK = k
          hitZone = z
          break
        }
      }
      if (!hitZone) return pts
      const esc = this.bestEscape(c(pts[hitK]), c(pts[hitK + 1]), hitZone, ignore)
      if (!esc) return null
      pts.splice(hitK + 1, 0, new VirtualPoint(namer.next(), esc[0], esc[1]))
    }
    return this.pathCrosses(pts, ignore) ? null : pts
  }
}

export class ForbiddenAreas {
  private readonly nodes = new Set<number>()
  private readonly edges = new Map<number, boolean>()
  private readonly index: ZoneIndex

  constructor(
    private readonly graph: NavGraph,
    readonly zones: AvoidZone[],
  ) {
    for (const z of zones) {
      for (const i of graph.nodesInBbox(z.bbox[0], z.bbox[2], z.bbox[1], z.bbox[3])) {
        if (z.contains([graph.lats[i], graph.lons[i]])) this.nodes.add(i)
      }
    }
    this.index = new ZoneIndex(zones)
  }

  get active() {
    return this.zones.length > 0
  }

  get ids(): string[] {
    return [...new Set(this.zones.map((z) => z.id))]
  }

  zoneAt(p: LatLon): AvoidZone | null {
    return this.zones.find((z) => z.contains(p)) ?? null
  }

  readonly edgeAllowed = (u: number, v: number): boolean => {
    if (this.nodes.has(u) || this.nodes.has(v)) return false
    const key = u < v ? u * this.graph.size + v : v * this.graph.size + u
    let allowed = this.edges.get(key)
    if (allowed === undefined) {
      allowed = !this.segmentHit(this.graph.coord(u), this.graph.coord(v))
      this.edges.set(key, allowed)
    }
    return allowed
  }

  segmentHit(a: LatLon, b: LatLon): AvoidZone | null {
    if (Math.abs(a[1] - b[1]) > 180) {
      const shift = b[1] > a[1] ? -360 : 360
      return this.planarHit(a, [b[0], b[1] + shift]) ?? this.planarHit([a[0], a[1] - shift], b)
    }
    return this.planarHit(a, b)
  }

  pathHit(path: PathPoint[]): AvoidZone | null {
    for (let k = 0; k + 1 < path.length; k++) {
      const z = this.segmentHit(this.graph.coord(path[k]), this.graph.coord(path[k + 1]))
      if (z) return z
    }
    return null
  }

  private planarHit(a: LatLon, b: LatLon): AvoidZone | null {
    return this.index.hit(a, b)
  }
}
