import { useMemo, useState } from "react"
import { Marker, useMap, useMapEvents } from "react-leaflet"
import L from "leaflet"
import { centerOfMass, booleanPointInPolygon, pointOnFeature, polygon as turfPolygon } from "@turf/turf"
import type { LatLon } from "../types"

export type FirLabel = {
  id: string
  nome: string
  posicao: LatLon
  tipo: "brasil" | "mundo"
  peso: number
}

const MIN_ZOOM = 3
const NOME_ZOOM = 6

function area(anel: LatLon[]): number {
  let lats = [Infinity, -Infinity]
  let lons = [Infinity, -Infinity]
  for (const [lat, lon] of anel) {
    lats = [Math.min(lats[0], lat), Math.max(lats[1], lat)]
    lons = [Math.min(lons[0], lon), Math.max(lons[1], lon)]
  }
  return (lats[1] - lats[0]) * (lons[1] - lons[0])
}

export function tamanhoFir(poligonos: LatLon[][][]): number {
  return poligonos.reduce((total, aneis) => total + (aneis[0] ? area(aneis[0]) : 0), 0)
}

export function pontoDoRotulo(poligonos: LatLon[][][]): LatLon | null {
  const maior = poligonos
    .filter((aneis) => aneis[0]?.length >= 4)
    .sort((a, b) => area(b[0]) - area(a[0]))[0]

  if (!maior) return null

  try {
    const poly = turfPolygon(maior.map((anel) => anel.map(([lat, lon]) => [lon, lat])))
    let ponto = centerOfMass(poly)
    if (!booleanPointInPolygon(ponto, poly)) ponto = pointOnFeature(poly)

    const [lon, lat] = ponto.geometry.coordinates
    return [lat, lon]
  } catch {
    return null
  }
}

function icone(label: FirLabel, comNome: boolean) {
  const el = document.createElement("div")
  el.className = `fir-label fir-label-${label.tipo}`

  const id = document.createElement("span")
  id.className = "fir-label-id"
  id.textContent = label.id
  el.append(id)

  if (comNome && label.nome && label.nome !== label.id) {
    const nome = document.createElement("span")
    nome.className = "fir-label-nome"
    nome.textContent = label.nome
    el.append(nome)
  }

  return L.divIcon({ className: "fir-label-anchor", html: el, iconSize: [0, 0] })
}

export function FirLabelsLayer({ labels }: { labels: FirLabel[] }) {
  const map = useMap()
  const [vista, setVista] = useState(() => ({ zoom: map.getZoom(), bounds: map.getBounds() }))

  useMapEvents({
    moveend: () => setVista({ zoom: map.getZoom(), bounds: map.getBounds() })
  })

  const comNome = vista.zoom >= NOME_ZOOM

  const ordenados = useMemo(() => [...labels].sort((a, b) => b.peso - a.peso), [labels])

  const visiveis = useMemo(() => {
    if (vista.zoom < MIN_ZOOM) return []

    const area = vista.bounds.pad(0.1)
    const ocupados: { x1: number; y1: number; x2: number; y2: number }[] = []
    const result: FirLabel[] = []

    for (const label of ordenados) {
      if (!area.contains(label.posicao)) continue

      const { x, y } = map.latLngToContainerPoint(label.posicao)
      const texto = comNome && label.nome !== label.id ? Math.max(label.id.length * 8, label.nome.length * 6) : label.id.length * 8
      const meiaLargura = texto / 2 + 4
      const meiaAltura = comNome ? 14 : 8
      const caixa = { x1: x - meiaLargura, y1: y - meiaAltura, x2: x + meiaLargura, y2: y + meiaAltura }

      const colide = ocupados.some((o) => caixa.x1 < o.x2 && caixa.x2 > o.x1 && caixa.y1 < o.y2 && caixa.y2 > o.y1)
      if (colide) continue

      ocupados.push(caixa)
      result.push(label)
    }

    return result
  }, [ordenados, vista, comNome, map])

  const icones = useMemo(() => {
    return new Map(labels.map((label) => [`${label.tipo}|${label.id}`, icone(label, comNome)]))
  }, [labels, comNome])

  return (
    <>
      {visiveis.map((label) => (
        <Marker
          key={`${label.tipo}|${label.id}`}
          position={label.posicao}
          icon={icones.get(`${label.tipo}|${label.id}`)!}
          interactive={false}
          keyboard={false}
        />
      ))}
    </>
  )
}
