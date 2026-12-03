import { haversineKm } from '../geo'
import { AirwayLevel, levelAllows, NavGraph } from '../graph/nav-graph'

export const BLOCKED_PENALTY = 10_000

export type EdgeFilter = (u: number, v: number) => boolean

const EMPTY: ReadonlySet<number> = new Set()

export interface PathResult {
  path: number[]
  cost: number
}

export class MinHeap {
  private readonly prio: number[] = []
  private readonly node: number[] = []

  get size() {
    return this.prio.length
  }

  push(p: number, n: number) {
    const { prio, node } = this
    let i = prio.length
    prio.push(p)
    node.push(n)
    while (i > 0) {
      const up = (i - 1) >> 1
      if (prio[up] < p || (prio[up] === p && node[up] <= n)) break
      prio[i] = prio[up]
      node[i] = node[up]
      i = up
    }
    prio[i] = p
    node[i] = n
  }

  pop(): [number, number] {
    const { prio, node } = this
    const top: [number, number] = [prio[0], node[0]]
    const p = prio.pop()!
    const n = node.pop()!
    const len = prio.length
    if (len) {
      let i = 0
      for (;;) {
        let c = 2 * i + 1
        if (c >= len) break
        if (c + 1 < len && (prio[c + 1] < prio[c] || (prio[c + 1] === prio[c] && node[c + 1] < node[c]))) c++
        if (p < prio[c] || (p === prio[c] && n <= node[c])) break
        prio[i] = prio[c]
        node[i] = node[c]
        i = c
      }
      prio[i] = p
      node[i] = n
    }
    return top
  }
}

export interface DirectOptions {
  maxKm: number
  factor: number
}

export function directFromEnv(): DirectOptions | undefined {
  const nm = Number(process.env.NAV_DCT_MAX_NM ?? 200)
  const factor = Number(process.env.NAV_DCT_FATOR ?? 1.01)
  if (!Number.isFinite(nm) || nm <= 0) return undefined
  return { maxKm: nm * 1.852, factor: Number.isFinite(factor) && factor >= 1 ? factor : 1.01 }
}

function forEachNeighbor(
  graph: NavGraph,
  u: number,
  level: AirwayLevel | null | undefined,
  isTarget: (v: number) => boolean,
  direct: DirectOptions | undefined,
  visit: (v: number, cost: number) => void,
) {
  const { adj, kinds } = graph
  for (const { v, km, level: lvl } of adj[u]) {
    if (!levelAllows(level, lvl) || (kinds[v] === 'A' && !isTarget(v))) continue
    visit(v, km)
  }
  if (!direct) return
  graph.forEachDirect(u, direct.maxKm, (v, km) => visit(v, km * direct.factor))
}

export function shortestPath(
  graph: NavGraph,
  src: number,
  dst: number,
  blocked: ReadonlySet<number> = EMPTY,
  level?: AirwayLevel | null,
  edgeAllowed?: EdgeFilter,
  direct?: DirectOptions,
): PathResult | null {
  if (src === dst) return { path: [src], cost: 0 }
  const { lats, lons } = graph
  const dlat = lats[dst]
  const dlon = lons[dst]

  const g = new Float64Array(graph.size).fill(Infinity)
  const prev = new Int32Array(graph.size).fill(-1)
  const done = new Uint8Array(graph.size)
  g[src] = 0
  const heap = new MinHeap()
  heap.push(haversineKm(lats[src], lons[src], dlat, dlon), src)
  const isTarget = (v: number) => v === dst

  let u = -1
  const relax = (v: number, cost: number) => {
    if (done[v]) return
    const nd = g[u] + (blocked.has(v) ? cost * BLOCKED_PENALTY : cost)
    if (nd >= g[v] - 1e-9) return
    if (edgeAllowed && !edgeAllowed(u, v)) return
    g[v] = nd
    prev[v] = u
    heap.push(nd + haversineKm(lats[v], lons[v], dlat, dlon), v)
  }

  while (heap.size) {
    u = heap.pop()[1]
    if (done[u]) continue
    done[u] = 1
    if (u === dst) break
    forEachNeighbor(graph, u, level, isTarget, direct, relax)
    if (direct && graph.kinds[dst] === 'A') {
      const km = haversineKm(lats[u], lons[u], dlat, dlon)
      if (km <= direct.maxKm) relax(dst, km * direct.factor)
    }
  }

  if (prev[dst] < 0) return null
  const path = [dst]
  while (path[path.length - 1] !== src) path.push(prev[path[path.length - 1]])
  path.reverse()
  return { path, cost: g[dst] }
}

export function costsFrom(
  graph: NavGraph,
  src: number,
  targets: Iterable<number>,
  blocked: ReadonlySet<number> = EMPTY,
  level?: AirwayLevel | null,
  edgeAllowed?: EdgeFilter,
  direct?: DirectOptions,
  restante?: (v: number) => number,
): Map<number, number> {
  const pending = new Set(targets)
  let melhor = Infinity
  const out = new Map<number, number>()
  if (pending.delete(src)) out.set(src, 0)
  const g = new Float64Array(graph.size).fill(Infinity)
  const done = new Uint8Array(graph.size)
  g[src] = 0
  const heap = new MinHeap()
  heap.push(0, src)
  const isTarget = (v: number) => pending.has(v)

  let u = -1
  const relax = (v: number, cost: number) => {
    if (done[v]) return
    const nd = g[u] + (blocked.has(v) ? cost * BLOCKED_PENALTY : cost)
    if (nd >= g[v] - 1e-9) return
    if (edgeAllowed && !edgeAllowed(u, v)) return
    g[v] = nd
    heap.push(nd, v)
  }

  while (heap.size && pending.size) {
    const [d, n] = heap.pop()
    if (done[n]) continue
    if (d >= melhor) break
    done[n] = 1
    u = n
    if (pending.delete(n)) {
      out.set(n, d)
      if (restante) melhor = Math.min(melhor, d + restante(n))
    }
    forEachNeighbor(graph, n, level, isTarget, direct, relax)
  }
  return out
}
