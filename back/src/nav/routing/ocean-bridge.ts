import { haversineKm } from '../geo'
import { AirwayLevel, AdjEdge, levelAllows, NavGraph } from '../graph/nav-graph'
import { EdgeFilter, MinHeap } from './astar'

const CANDIDATOS = 250
const PESO_DIRETO = 3

export interface Ponte {
  de: number
  para: number
  km: number
}

export function pontoOceanica(
  graph: NavGraph,
  src: number,
  dst: number,
  level: AirwayLevel | null | undefined,
  edgeAllowed: EdgeFilter | undefined,
  trechoProibido?: (a: number, b: number) => boolean,
): Ponte | null {
  const ida = distancias(graph, src, graph.adj, level, edgeAllowed, false)
  const volta = distancias(graph, dst, reverso(graph), level, edgeAllowed, true)
  const { lats, lons, kinds } = graph
  const km = (a: number, b: number) =>
    haversineKm(lats[a], lons[a], lats[b], lons[b])

  const melhores = (dist: Float64Array, alvo: number) => {
    const lista: [number, number][] = []
    for (let n = 0; n < graph.size; n++) {
      if (dist[n] === Infinity || kinds[n] === 'A' || kinds[n] === 'P') continue
      lista.push([dist[n] + PESO_DIRETO * km(n, alvo), n])
    }
    return lista
      .sort((a, b) => a[0] - b[0])
      .slice(0, CANDIDATOS)
      .map(([, n]) => n)
  }

  const ladoOrigem = melhores(ida, dst)
  const ladoDestino = melhores(volta, src)
  let melhor: Ponte | null = null
  let melhorTotal = Infinity

  for (const a of ladoOrigem) {
    for (const b of ladoDestino) {
      if (a === b) continue
      const ponte = km(a, b)
      const total = ida[a] + PESO_DIRETO * ponte + volta[b]
      if (total >= melhorTotal) continue
      if (trechoProibido?.(a, b)) continue
      melhorTotal = total
      melhor = { de: a, para: b, km: ponte }
    }
  }

  return melhor
}

function distancias(
  graph: NavGraph,
  inicio: number,
  adj: AdjEdge[][],
  level: AirwayLevel | null | undefined,
  edgeAllowed: EdgeFilter | undefined,
  reversa: boolean,
): Float64Array {
  const dist = new Float64Array(graph.size).fill(Infinity)
  dist[inicio] = 0
  const fila = new MinHeap()
  fila.push(0, inicio)
  const feito = new Uint8Array(graph.size)

  while (fila.size) {
    const [d, u] = fila.pop()
    if (feito[u]) continue
    feito[u] = 1

    for (const { v, km, level: lvl } of adj[u]) {
      if (!levelAllows(level, lvl)) continue
      if (graph.kinds[v] === 'A') continue
      if (edgeAllowed && !(reversa ? edgeAllowed(v, u) : edgeAllowed(u, v)))
        continue
      if (d + km < dist[v]) {
        dist[v] = d + km
        fila.push(dist[v], v)
      }
    }
  }

  return dist
}

const reversos = new WeakMap<NavGraph, AdjEdge[][]>()

function reverso(graph: NavGraph): AdjEdge[][] {
  let rev = reversos.get(graph)
  if (rev) return rev
  rev = Array.from({ length: graph.size }, () => [] as AdjEdge[])
  graph.adj.forEach((arestas, u) => {
    for (const e of arestas) rev![e.v].push({ v: u, km: e.km, level: e.level })
  })
  reversos.set(graph, rev)
  return rev
}
