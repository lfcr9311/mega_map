/* eslint-disable */
import type { AreaNotamCsv, LatLon } from "../types"

export function hasCircleGeometry(area: AreaNotamCsv): area is AreaNotamCsv & {
  geometry_type: "CIRCLE"
  center: LatLon
  radius_m: number
} {
  return (
    area.geometry_type === "CIRCLE" &&
    Array.isArray(area.center) &&
    area.center.length >= 2 &&
    Number.isFinite(area.center[0]) &&
    Number.isFinite(area.center[1]) &&
    typeof area.radius_m === "number" &&
    Number.isFinite(area.radius_m)
  )
}

export function parseAltitudeFeet(value?: string | null): number | null {
  const raw = String(value ?? "").trim().toUpperCase().replace(/(\d),(\d)/g, "$1.$2")
  if (!raw) return null

  if (/\b(UNL|UNLIMITED)\b/.test(raw)) return Infinity
  if (/^(SFC|GND|MSL)\b/.test(raw)) return 0

  const numero = (texto: string) => Number(texto)

  const fl = raw.match(/\bF(?:L)?\s*(\d{1,3}(?:\.\d+)?)\b/) ?? raw.match(/\b(\d{1,3}(?:\.\d+)?)\s*FL\b/)
  if (fl) return numero(fl[1]) * 100

  const metros = raw.match(/\b(\d+(?:\.\d+)?)\s*M\b/)
  if (metros) return Math.round(numero(metros[1]) * 3.28084)

  const pes = raw.match(/\b(\d+(?:\.\d+)?)\s*FT\b/)
  if (pes) return numero(pes[1])

  const solto = raw.match(/\b(\d+(?:\.\d+)?)\b/)
  if (solto) {
    const n = numero(solto[1])
    if (n === 0) return 0
    return n <= 999 ? n * 100 : n
  }

  return null
}

export function isUpperLimitHigh(area: AreaNotamCsv): boolean {
  const feet = parseAltitudeFeet(area.g)
  return feet !== null && feet > 10000
}

export function limitesFt(f?: string | null, g?: string | null): [number, number] {
  return [parseAltitudeFeet(f) ?? 0, parseAltitudeFeet(g) ?? Infinity]
}
