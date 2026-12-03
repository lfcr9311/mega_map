import type {
  LatLon,
  WaypointModel,
} from '../../models/notams/aisweb-response.model'
import { isFiniteCoord, dmsToDecimal, normalizeIdent } from './primitives'

export class WaypointRowParser {
  parseWaypointRow(row: unknown[]): WaypointModel | null {
    if (!Array.isArray(row) || row.length < 3) {
      return null
    }

    const ident = this.extractWaypointIdentFromArray(row)
    const coordinate = this.extractWaypointCoordinateFromArray(row)

    if (!ident) return null
    if (!coordinate) return null

    return {
      ident,
      latitude: coordinate[0],
      longitude: coordinate[1],
    }
  }

  private extractWaypointIdentFromArray(row: unknown[]): string {
    for (const value of row) {
      const text = normalizeIdent(String(value ?? ''))

      if (/^[A-Z]{5}$/.test(text)) {
        return text
      }
    }

    return ''
  }

  private extractWaypointCoordinateFromArray(row: unknown[]): LatLon | null {
    const numericCoords: number[] = []
    const dmsLat: number[] = []
    const dmsLon: number[] = []

    for (const value of row) {
      const text = String(value ?? '').trim()
      if (!text) continue

      const dms = this.parseSingleDmsCoordinate(text)
      if (Number.isFinite(dms)) {
        if (/[NS]/i.test(text)) {
          dmsLat.push(dms)
        }
        if (/[EW]/i.test(text)) {
          dmsLon.push(dms)
        }
        continue
      }

      const numeric = this.parseDecimalCoordinate(text)
      if (Number.isFinite(numeric)) {
        numericCoords.push(numeric)
      }
    }

    if (dmsLat.length && dmsLon.length) {
      const coord: LatLon = [dmsLat[0], dmsLon[0]]
      return isFiniteCoord(coord) ? coord : null
    }

    for (let i = 0; i < numericCoords.length - 1; i++) {
      const lat = numericCoords[i]
      const lon = numericCoords[i + 1]
      const coord: LatLon = [lat, lon]

      if (isFiniteCoord(coord)) {
        return coord
      }
    }

    return null
  }

  private parseDecimalCoordinate(value: unknown): number {
    if (typeof value === 'number') {
      return Number.isFinite(value) ? value : Number.NaN
    }

    const text = String(value ?? '').trim()
    if (!text) return Number.NaN

    if (/[°'"NSWE]/i.test(text)) {
      return Number.NaN
    }

    const normalized = text.replace(',', '.')
    const parsed = Number(normalized)

    if (!Number.isFinite(parsed)) {
      return Number.NaN
    }

    if (Math.abs(parsed) > 180) {
      return Number.NaN
    }

    return parsed
  }

  private parseSingleDmsCoordinate(value: unknown): number {
    const text = String(value ?? '')
      .trim()
      .toUpperCase()
    if (!text) return Number.NaN

    const match = text.match(
      /^(\d{1,3})\D+(\d{1,2})\D+(\d{1,2}(?:[.,]\d+)?)\D*([NSWE])$/,
    )
    if (!match) return Number.NaN

    const deg = Number(match[1])
    const min = Number(match[2])
    const sec = Number(match[3].replace(',', '.'))
    const hemi = match[4]

    if (!Number.isFinite(deg)) return Number.NaN
    if (!Number.isFinite(min)) return Number.NaN
    if (!Number.isFinite(sec)) return Number.NaN

    return dmsToDecimal(deg, min, sec, hemi)
  }
}
