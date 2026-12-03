import { gunzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { haversineKm, LatLon } from '../geo'

export class VirtualPoint {
  constructor(
    readonly ident: string,
    readonly lat: number,
    readonly lon: number,
  ) {}
}

export type PathPoint = number | VirtualPoint

export const isVirtual = (p: PathPoint): p is VirtualPoint => typeof p !== 'number'

export function samePoint(a: PathPoint, b: PathPoint): boolean {
  if (isVirtual(a) && isVirtual(b)) return a.ident === b.ident && a.lat === b.lat && a.lon === b.lon
  return a === b
}

export type AirwayLevel = 'H' | 'L'
export type EdgeLevel = AirwayLevel | ''

export type GraphNode = [string, number, number, string, string]
export type GraphEdge = [number, number, number, string, string?]
export type GraphProcPoint = [number, string, number, string]
export type GraphProc = [string, string, string, GraphProcPoint[]]
export type GraphRunway = [number, number, number]

export interface GraphData {
  n: GraphNode[]
  e: GraphEdge[]
  p: Record<string, GraphProc[]>
  r: Record<string, GraphRunway[]>
}

export interface GraphMeta {
  source?: string
  cycle?: string | null
  area?: string[] | null
  built_at?: string
  directions?: Record<string, unknown> | null
}

export interface NavgraphFile {
  format: number
  meta: GraphMeta
  graph: GraphData
}

export function airwayLevel(designator: string): EdgeLevel {
  if (!designator) return ''
  return designator.startsWith('U') ? 'H' : 'L'
}

export function levelAllows(wanted: AirwayLevel | null | undefined, edge: EdgeLevel): boolean {
  return !wanted || !edge || edge === wanted
}

export interface ProcPoint {
  node: number
  pathTerm: string
  altitudeFt: number
  altDesc: string
}

export class RawProcedure {
  constructor(
    readonly kind: string,
    readonly name: string,
    readonly transition: string,
    readonly points: ProcPoint[],
  ) {}

  get isRunwayTransition() {
    return this.transition.startsWith('RW')
  }

  get nodes() {
    return this.points.map((p) => p.node)
  }
}

export interface RunwayInfo {
  ident: string
  bearing: number
  lengthFt: number
  elevationFt: number
}

export interface AdjEdge {
  v: number
  km: number
  level: EdgeLevel
}

const GRID_DEG = 1

export class NavGraph {
  readonly meta: GraphMeta
  readonly idents: string[]
  readonly lats: number[]
  readonly lons: number[]
  readonly kinds: string[]
  readonly adj: AdjEdge[][]
  readonly edgeCount: number
  readonly byIcao = new Map<string, number>()
  readonly airportIds: number[]
  readonly procedures = new Map<string, RawProcedure[]>()
  readonly runways = new Map<string, RunwayInfo[]>()

  private readonly airways = new Map<string, string[]>()
  private readonly byName = new Map<string, number[]>()
  private readonly grid = new Map<string, number[]>()
  private readonly airwayLinks = new Map<string, Map<number, number[]>>()

  constructor(graph: GraphData, meta: GraphMeta = {}) {
    this.meta = meta
    const n = graph.n
    this.idents = n.map((x) => x[0])
    this.lats = n.map((x) => x[1])
    this.lons = n.map((x) => x[2])
    this.kinds = n.map((x) => x[3])
    this.adj = n.map(() => [])

    const seen = new Set<string>()
    for (const [a, b, km, aw, way = ''] of graph.e) {
      const level = airwayLevel(aw)
      if (way !== '<') this.adj[a].push({ v: b, km, level })
      if (way !== '>') this.adj[b].push({ v: a, km, level })
      const key = a < b ? `${a},${b}` : `${b},${a}`
      if (aw) {
        const names = this.airways.get(key)
        if (names) names.push(aw)
        else this.airways.set(key, [aw])
        this.linkAirway(aw, a, b)
      }
      seen.add(key)
    }
    this.edgeCount = seen.size

    this.idents.forEach((ident, i) => {
      const list = this.byName.get(ident)
      if (list) list.push(i)
      else this.byName.set(ident, [i])
      if (this.kinds[i] === 'A') this.byIcao.set(ident, i)
      const cell = this.cell(this.lats[i], this.lons[i])
      const inCell = this.grid.get(cell)
      if (inCell) inCell.push(i)
      else this.grid.set(cell, [i])
    })
    this.airportIds = [...this.byIcao.values()].sort((a, b) => cmp(this.idents[a], this.idents[b]))

    for (const [icao, plist] of Object.entries(graph.p)) {
      this.procedures.set(
        icao,
        plist.map(
          (p) =>
            new RawProcedure(
              p[0],
              p[1],
              String(p[2]),
              p[3].map(([node, pathTerm, altitudeFt, altDesc]) => ({ node, pathTerm, altitudeFt, altDesc })),
            ),
        ),
      )
    }
    for (const [icao, rs] of Object.entries(graph.r)) {
      this.runways.set(
        icao,
        rs.map(([bearing, lengthFt, elevationFt]) => ({
          ident: String(Math.floor(bearing / 10 + 0.5) || 36).padStart(2, '0'),
          bearing,
          lengthFt,
          elevationFt,
        })),
      )
    }
  }

  static load(path: string): NavGraph {
    const doc = JSON.parse(gunzipSync(readFileSync(path)).toString('utf-8')) as NavgraphFile
    return new NavGraph(doc.graph, doc.meta)
  }

  get size() {
    return this.idents.length
  }

  coord(p: PathPoint): LatLon {
    return isVirtual(p) ? [p.lat, p.lon] : [this.lats[p], this.lons[p]]
  }

  ident(p: PathPoint): string {
    return isVirtual(p) ? p.ident : this.idents[p]
  }

  kind(p: PathPoint): string {
    return isVirtual(p) ? 'V' : this.kinds[p]
  }

  distanceKm(a: PathPoint, b: PathPoint): number {
    const [la1, lo1] = this.coord(a)
    const [la2, lo2] = this.coord(b)
    return haversineKm(la1, lo1, la2, lo2)
  }

  pathKm(path: PathPoint[]): number {
    let km = 0
    for (let k = 0; k + 1 < path.length; k++) km += this.distanceKm(path[k], path[k + 1])
    return km
  }

  airwayBetween(a: PathPoint, b: PathPoint, level?: AirwayLevel | null): string {
    if (isVirtual(a) || isVirtual(b)) return ''
    const names = this.airways.get(a < b ? `${a},${b}` : `${b},${a}`)
    if (!names) return ''
    if (level) {
      const match = names.filter((n) => airwayLevel(n) === level)
      if (match.length) return match[match.length - 1]
    }
    return names[names.length - 1]
  }

  hasAirway(designator: string): boolean {
    return this.airwayLinks.has(designator)
  }

  airwaySegment(designator: string, from: string, to: string, near?: LatLon): number[] | null {
    const links = this.airwayLinks.get(designator)
    if (!links) return null
    const starts = (this.byName.get(from) ?? []).filter((i) => links.has(i))
    const ends = new Set((this.byName.get(to) ?? []).filter((i) => links.has(i)))
    if (!starts.length || !ends.size) return null
    if (near) {
      const d = (i: number) => haversineKm(near[0], near[1], this.lats[i], this.lons[i])
      starts.sort((a, b) => d(a) - d(b))
    }
    for (const start of starts) {
      const prev = new Map<number, number>([[start, -1]])
      const queue = [start]
      for (let q = 0; q < queue.length; q++) {
        const u = queue[q]
        if (ends.has(u) && u !== start) {
          const path = [u]
          while (prev.get(path[path.length - 1]) !== -1) path.push(prev.get(path[path.length - 1])!)
          return path.reverse()
        }
        for (const v of links.get(u) ?? []) {
          if (!prev.has(v)) {
            prev.set(v, u)
            queue.push(v)
          }
        }
      }
    }
    return null
  }

  resolveIdent(ident: string, near?: LatLon | null, fixesOnly = false): number | null {
    let cands = this.byName.get(ident.trim().toUpperCase())
    if (cands && fixesOnly) cands = cands.filter((c) => this.kinds[c] !== 'A')
    if (!cands || !cands.length) return null
    if (cands.length === 1 || !near) return cands[0]
    let best = cands[0]
    let bestKm = Infinity
    for (const c of cands) {
      const km = haversineKm(near[0], near[1], this.lats[c], this.lons[c])
      if (km < bestKm) {
        best = c
        bestKm = km
      }
    }
    return best
  }

  searchAirports(q: string, limit = 8): number[] {
    const query = q.trim().toUpperCase()
    if (!query) return []
    const exact: number[] = []
    const prefix: number[] = []
    const contains: number[] = []
    for (const i of this.airportIds) {
      const ident = this.idents[i]
      if (ident === query) exact.push(i)
      else if (ident.startsWith(query)) prefix.push(i)
      else if (ident.includes(query)) contains.push(i)
    }
    return [...exact, ...prefix, ...contains].slice(0, limit)
  }

  *nodesInBbox(south: number, west: number, north: number, east: number): Generator<number> {
    const r0 = Math.floor(south / GRID_DEG)
    const r1 = Math.floor(north / GRID_DEG)
    const c0 = Math.floor(west / GRID_DEG)
    const c1 = Math.floor(east / GRID_DEG)
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        for (const i of this.grid.get(`${r},${c}`) ?? []) {
          if (south <= this.lats[i] && this.lats[i] <= north && west <= this.lons[i] && this.lons[i] <= east) {
            yield i
          }
        }
      }
    }
  }

  *edgesInBbox(
    south: number,
    west: number,
    north: number,
    east: number,
    level?: AirwayLevel | null,
  ): Generator<[number, number]> {
    const inside = new Set(this.nodesInBbox(south, west, north, east))
    const seen = new Set<string>()
    for (const u of inside) {
      for (const { v, level: lvl } of this.adj[u]) {
        if (!levelAllows(level, lvl) || !inside.has(v)) continue
        const key = u < v ? `${u},${v}` : `${v},${u}`
        if (seen.has(key)) continue
        seen.add(key)
        yield u < v ? [u, v] : [v, u]
      }
    }
  }

  forEachDirect(u: number, maxKm: number, visit: (v: number, km: number) => void) {
    if (maxKm <= 0) return
    const lat = this.lats[u]
    const lon = this.lons[u]
    const dLat = maxKm / 111.2
    const dLon = Math.min(180, dLat / Math.max(Math.cos((lat * Math.PI) / 180), 0.05))
    for (const v of this.nodesInBbox(lat - dLat, lon - dLon, lat + dLat, lon + dLon)) {
      if (v === u || this.kinds[v] !== 'W') continue
      const km = haversineKm(lat, lon, this.lats[v], this.lons[v])
      if (km <= maxKm) visit(v, km)
    }
  }

  nearestFix(p: LatLon, maxKm = 400): number | null {
    for (const raio of [40, 120, maxKm]) {
      const dLat = raio / 111.2
      const dLon = Math.min(180, dLat / Math.max(Math.cos((p[0] * Math.PI) / 180), 0.05))
      let best: number | null = null
      let bestKm = raio
      for (const i of this.nodesInBbox(p[0] - dLat, p[1] - dLon, p[0] + dLat, p[1] + dLon)) {
        if (this.kinds[i] !== 'W' || !this.adj[i].length) continue
        const km = haversineKm(p[0], p[1], this.lats[i], this.lons[i])
        if (km <= bestKm) {
          best = i
          bestKm = km
        }
      }
      if (best !== null) return best
    }
    return null
  }

  nodeNear(p: LatLon, maxKm = 2): number | null {
    const d = maxKm / 111.2 + 0.01
    let best: number | null = null
    let bestKm = maxKm
    for (const i of this.nodesInBbox(p[0] - d, p[1] - d, p[0] + d, p[1] + d)) {
      if (this.kinds[i] === 'P') continue
      const km = haversineKm(p[0], p[1], this.lats[i], this.lons[i])
      if (km <= bestKm) {
        best = i
        bestKm = km
      }
    }
    return best
  }

  private cell(lat: number, lon: number) {
    return `${Math.floor(lat / GRID_DEG)},${Math.floor(lon / GRID_DEG)}`
  }

  private linkAirway(designator: string, a: number, b: number) {
    let links = this.airwayLinks.get(designator)
    if (!links) {
      links = new Map()
      this.airwayLinks.set(designator, links)
    }
    for (const [u, v] of [[a, b], [b, a]]) {
      const list = links.get(u)
      if (list) list.push(v)
      else links.set(u, [v])
    }
  }
}

export const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
