import type { LatLon } from '../geo'
import { isVirtual, NavGraph, PathPoint, VirtualPoint } from '../graph/nav-graph'
import { DirectOptions, shortestPath } from './astar'
import { Avoidance, AvoidZone, VirtualNamer } from './avoidance'

export interface PontoRota {
  lat: number
  lon: number
  ident?: string
}

export interface TrechoDesviado {
  de: string
  para: string
  rota: string
  areas: string[]
}

export interface ResultadoDesvio {
  pontos: PontoRota[]
  trechos: TrechoDesviado[]
  avisos: string[]
}

const coord = (p: PontoRota): LatLon => [p.lat, p.lon]
export function coordIcao(lat: number, lon: number): string {
  const parte = (v: number, graus: number, pos: string, neg: string) => {
    const minutos = Math.round(Math.abs(v) * 60)
    const g = String(Math.floor(minutos / 60)).padStart(graus, '0')
    const m = String(minutos % 60).padStart(2, '0')
    return `${g}${m}${v < 0 ? neg : pos}`
  }
  return parte(lat, 2, 'N', 'S') + parte(lon, 3, 'E', 'W')
}


export function desviarRota(
  graph: NavGraph,
  pontos: PontoRota[],
  av: Avoidance,
  direct?: DirectOptions,
): ResultadoDesvio {
  const trechos: TrechoDesviado[] = []
  const avisos: string[] = []
  if (pontos.length < 2 || !av.active) return { pontos, trechos, avisos }
  const nome = (p: PontoRota) => {
    if (p.ident) return p.ident
    const n = graph.nodeNear(coord(p), 0.5)
    return n !== null ? graph.idents[n] : coordIcao(p.lat, p.lon)
  }

  const ignorar = av.zonesAt([coord(pontos[0]), coord(pontos[pontos.length - 1])])
  const filtro = av.hardFilter(ignorar)
  const namer = new VirtualNamer()
  const dentro = (p: PontoRota) => av.zones.some((z) => !ignorar.has(z) && z.contains(coord(p)))

  const out: PontoRota[] = [pontos[0]]
  let i = 0
  while (i < pontos.length - 1) {
    const proximo = pontos[i + 1]
    if (!av.segmentHit(coord(out[out.length - 1]), coord(proximo), ignorar)) {
      out.push(proximo)
      i++
      continue
    }

    let s = out.length - 1
    while (s > 0 && dentro(out[s])) s--
    let e = i + 1
    while (e < pontos.length - 1 && dentro(pontos[e])) e++
    const inicio = out[s]
    const fim = pontos[e]

    const areas = new Set<AvoidZone>()
    const original = [inicio, ...pontos.slice(i + 1, e + 1)]
    for (let k = 0; k + 1 < original.length; k++) {
      const z = av.segmentHit(coord(original[k]), coord(original[k + 1]), ignorar)
      if (z) areas.add(z)
    }
    const nomesAreas = [...new Set([...areas].map((z) => z.id))]

    const via = caminho(graph, inicio, fim, av, filtro, ignorar, namer, nome, direct)
    if (via) {
      out.splice(s + 1)
      out.push(...via.pontos, fim)
      trechos.push({ de: nome(inicio), para: nome(fim), rota: via.texto, areas: nomesAreas })
    } else {
      out.push(...pontos.slice(i + 1, e + 1))
      avisos.push(`Sem desvio livre entre ${nome(inicio)} e ${nome(fim)} (${nomesAreas.join(', ')}).`)
    }
    i = e
  }

  return { pontos: out, trechos, avisos }
}

function caminho(
  graph: NavGraph,
  inicio: PontoRota,
  fim: PontoRota,
  av: Avoidance,
  filtro: (u: number, v: number) => boolean,
  ignorar: ReadonlySet<AvoidZone>,
  namer: VirtualNamer,
  nome: (p: PontoRota) => string,
  direct?: DirectOptions,
): { pontos: PontoRota[]; texto: string } | null {
  const a = graph.nodeNear(coord(inicio))
  const b = graph.nodeNear(coord(fim))

  if (a !== null && b !== null && a !== b) {
    const r = shortestPath(graph, a, b, undefined, null, filtro, direct)
    if (r) {
      const texto = [nome(inicio)]
      for (let k = 0; k + 1 < r.path.length; k++) {
        texto.push(graph.airwayBetween(r.path[k], r.path[k + 1]) || 'DCT', graph.idents[r.path[k + 1]])
      }
      texto[texto.length - 1] = nome(fim)
      return {
        pontos: r.path.slice(1, -1).map((n) => ({ lat: graph.lats[n], lon: graph.lons[n], ident: graph.idents[n] })),
        texto: texto.join(' '),
      }
    }
  }

  const ends: PathPoint[] = [
    new VirtualPoint(nome(inicio), inicio.lat, inicio.lon),
    new VirtualPoint(nome(fim), fim.lat, fim.lon),
  ]
  const livre = av.clearRoute(ends, namer, ignorar)
  if (!livre) return null
  const meio = livre
    .slice(1, -1)
    .filter(isVirtual)
    .map((p) => ({ lat: p.lat, lon: p.lon, ident: coordIcao(p.lat, p.lon) }))
  return {
    pontos: meio,
    texto: [nome(inicio), ...meio.map((p) => p.ident), nome(fim)].join(' DCT '),
  }
}
