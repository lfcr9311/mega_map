import type { AreaTemporaria, LatLon, RotaAnalisada } from "../types"
import { rotaKey } from "../app/keys"
import { lineIntersectsPolygon } from "./geometry"
import { normalizeLine, normalizeRing } from "./normalizers"

export type AreaRotaImpactada = {
  area: string
  rota: RotaAnalisada
}

type Bounds = { minLat: number; maxLat: number; minLon: number; maxLon: number }

function boundsOf(coords: LatLon[]): Bounds {
  let minLat = Infinity
  let maxLat = -Infinity
  let minLon = Infinity
  let maxLon = -Infinity

  for (const [lat, lon] of coords) {
    if (lat < minLat) minLat = lat
    if (lat > maxLat) maxLat = lat
    if (lon < minLon) minLon = lon
    if (lon > maxLon) maxLon = lon
  }

  return { minLat, maxLat, minLon, maxLon }
}

function overlaps(a: Bounds, b: Bounds) {
  return a.minLat <= b.maxLat && a.maxLat >= b.minLat && a.minLon <= b.maxLon && a.maxLon >= b.minLon
}

export function calcularRelacaoAreasRotas(
  areas: AreaTemporaria[],
  rotas: RotaAnalisada[]
): AreaRotaImpactada[] {
  const rotasNormalizadas = rotas
    .map((rota) => {
      const coords = normalizeLine(rota.coords_latlon)
      return { rota, coords, bounds: coords.length >= 2 ? boundsOf(coords) : null }
    })
    .filter((item) => item.bounds !== null)

  const result: AreaRotaImpactada[] = []

  for (const area of areas) {
    const polygon = normalizeRing(area.coords_latlon)
    if (polygon.length < 3) continue

    const areaBounds = boundsOf(polygon)
    const vistas = new Set<string>()

    for (const item of rotasNormalizadas) {
      if (!overlaps(areaBounds, item.bounds!)) continue
      if (!lineIntersectsPolygon(item.coords, polygon)) continue

      const key = rotaKey(item.rota)
      if (vistas.has(key)) continue
      vistas.add(key)

      result.push({ area: area.nome, rota: item.rota })
    }
  }

  return result.sort(
    (a, b) =>
      a.area.localeCompare(b.area) ||
      a.rota.ident.localeCompare(b.rota.ident) ||
      String(a.rota.eobt).localeCompare(String(b.rota.eobt))
  )
}

function csvCell(value: unknown) {
  const text = String(value ?? "")
  return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function relacaoParaCsv(linhas: AreaRotaImpactada[]): string {
  const header = ["Area", "Voo", "Origem", "Destino", "EOBT", "ETA", "Aeronave", "Nivel", "Rota"]
  const rows = linhas.map(({ area, rota }) => [
    area,
    rota.ident,
    rota.origem,
    rota.destino,
    rota.eobt,
    rota.eta,
    rota.tipo_anv,
    rota.nivel_voo,
    rota.rota_texto
  ])

  return "﻿" + [header, ...rows].map((row) => row.map(csvCell).join(";")).join("\r\n")
}
