import { haversineKm, roundHalfEven } from '../geo'
import type { GraphData, GraphEdge, GraphNode, GraphProc, GraphRunway } from '../graph/nav-graph'
import type { NavData } from '../sources/nav-source'
import { isOneWay, Segment } from './eaip'

export const FORMAT_VERSION = 1

const CONNECTORS_PER_AIRPORT = 2
const CONNECTOR_MAX_KM = 250
const AREA_MARGIN_DEG = 3

export function buildNavgraph(data: NavData, areas?: string[] | null): GraphData {
  const idx = new Map<string, number>()
  const nodes: GraphNode[] = []

  const nodeId = (ident: string, lat: number, lon: number, kind: string, name = '') => {
    const rlat = roundHalfEven(lat, 5)
    const rlon = roundHalfEven(lon, 5)
    const key = `${rlat},${rlon},${ident}`
    let g = idx.get(key)
    if (g === undefined) {
      g = nodes.length
      idx.set(key, g)
      nodes.push([ident, rlat, rlon, kind, name])
    }
    return g
  }

  const keep = areas?.length ? areas.map((a) => a.trim().toUpperCase()) : null
  const inArea = (icao: string) => !keep || keep.some((k) => icao.startsWith(k))
  const box = keep ? areaBox(data, inArea) : null
  const inBox = (lat: number, lon: number) =>
    !box || (box[0] <= lat && lat <= box[1] && box[2] <= lon && lon <= box[3])

  const edges: GraphEdge[] = []
  for (const a of data.airways) {
    if (keep && !(inBox(a.from_lat, a.from_lon) || inBox(a.to_lat, a.to_lon))) continue
    const u = nodeId(a.from, a.from_lat, a.from_lon, 'W')
    const v = nodeId(a.to, a.to_lat, a.to_lon, 'W')
    if (u === v) continue
    const edge: GraphEdge = [u, v, a.km, a.airway || '']
    if (a.direction !== undefined) edge.push(a.direction)
    edges.push(edge)
  }

  const aptIds = new Map<string, number>()
  for (const a of data.airports) {
    if (inArea(a.icao)) aptIds.set(a.icao, nodeId(a.icao, a.lat, a.lon, 'A', a.icao))
  }

  const awyNodes: number[] = []
  nodes.forEach((n, i) => {
    if (n[3] === 'W') awyNodes.push(i)
  })
  for (const ai of aptIds.values()) {
    const la = nodes[ai][1]
    const lo = nodes[ai][2]
    const best: [number, number][] = []
    for (const j of awyNodes) {
      if (Math.abs(nodes[j][1] - la) > 2 || Math.abs(nodes[j][2] - lo) > 2.5) continue
      best.push([haversineKm(la, lo, nodes[j][1], nodes[j][2]), j])
    }
    best.sort((x, y) => x[0] - y[0] || x[1] - y[1])
    for (const [km, j] of best.slice(0, CONNECTORS_PER_AIRPORT)) {
      if (km <= CONNECTOR_MAX_KM) edges.push([ai, j, roundHalfEven(km, 3), ''])
    }
  }

  const rwys: Record<string, GraphRunway[]> = {}
  for (const icao of aptIds.keys()) {
    const rs = data.runways[icao]
    if (rs?.length) rwys[icao] = rs.map((r) => [r.bearing, r.length_ft, r.elevation_ft])
  }

  const procs: Record<string, GraphProc[]> = {}
  const kinds: [keyof Pick<NavData, 'sids' | 'stars' | 'approaches'>, string][] = [
    ['sids', 'S'], ['stars', 'T'], ['approaches', 'A'],
  ]
  for (const [param, kind] of kinds) {
    for (const [icao, plist] of Object.entries(data[param])) {
      if (!aptIds.has(icao)) continue
      for (const p of plist) {
        const pts = p.points.map(
          (pt) => [nodeId(pt.ident, pt.lat, pt.lon, 'P'), pt.path_term, pt.altitude_ft, pt.alt_desc] as GraphProc[3][number],
        )
        if (pts.length >= 2) (procs[icao] ??= []).push([kind, p.name, p.transition, pts])
      }
    }
  }

  return { n: nodes, e: edges, p: procs, r: rwys }
}

function areaBox(data: NavData, inArea: (icao: string) => boolean): [number, number, number, number] {
  const pts = data.airports.filter((a) => inArea(a.icao))
  if (!pts.length) return [-90, 90, -180, 180]
  const lats = pts.map((a) => a.lat)
  const lons = pts.map((a) => a.lon)
  return [
    Math.min(...lats) - AREA_MARGIN_DEG, Math.max(...lats) + AREA_MARGIN_DEG,
    Math.min(...lons) - AREA_MARGIN_DEG, Math.max(...lons) + AREA_MARGIN_DEG,
  ]
}

export function applyDirections(graph: GraphData, segments: Iterable<Segment>) {
  const byLeg = new Map<string, number[]>()
  const key = (route: string, a: string, b: string) => `${route}\0${a}\0${b}`
  graph.e.forEach((e, i) => {
    if (e[3]) {
      const k = key(e[3], graph.n[e[0]][0], graph.n[e[1]][0])
      const list = byLeg.get(k)
      if (list) list.push(i)
      else byLeg.set(k, [i])
    }
    if (e.length < 5) e.push('')
  })

  const report = { segments: 0, one_way: 0, marked: 0, missing: [] as string[] }
  for (const s of segments) {
    report.segments += 1
    const same = byLeg.get(key(s.route, s.start, s.end)) ?? []
    const opposite = byLeg.get(key(s.route, s.end, s.start)) ?? []
    if (!same.length && !opposite.length) {
      report.missing.push(`${s.route} ${s.start}-${s.end}`)
      continue
    }
    if (!isOneWay(s)) continue
    report.one_way += 1
    for (const i of same) {
      graph.e[i][4] = s.forward ? '>' : '<'
      report.marked += 1
    }
    for (const i of opposite) {
      graph.e[i][4] = s.forward ? '<' : '>'
      report.marked += 1
    }
  }
  return report
}

