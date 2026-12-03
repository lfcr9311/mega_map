import type { LatLon } from '../../models/notams/aisweb-response.model'

export const EARTH_RADIUS_M = 6371000
export const NM_TO_M = 1852

export function normalizeIdent(value?: string | null): string {
  return String(value ?? '')
    .trim()
    .toUpperCase()
}

export function isFiniteCoord(coord: LatLon): boolean {
  return (
    Array.isArray(coord) &&
    coord.length === 2 &&
    Number.isFinite(coord[0]) &&
    Number.isFinite(coord[1]) &&
    Math.abs(coord[0]) <= 90 &&
    Math.abs(coord[1]) <= 180
  )
}

export function dmsToDecimal(
  deg: number,
  min: number,
  sec: number,
  hemi: string,
): number {
  const value = deg + min / 60 + sec / 3600
  return hemi === 'S' || hemi === 'W' ? -value : value
}

export function toRadians(value: number): number {
  return (value * Math.PI) / 180
}
