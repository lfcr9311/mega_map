import type {
  AiswebItemModel,
  LatLon,
} from '../../models/notams/aisweb-response.model'
import {
  EARTH_RADIUS_M,
  NM_TO_M,
  isFiniteCoord,
  toRadians,
  dmsToDecimal,
} from './primitives'
import type { NotamClassifier } from './notam-classifier'

export type GeometryParserType =
  | 'geojson'
  | 'wkt'
  | 'geo-dms'
  | 'textE-dms'
  | 'aip'
  | 'circle'
  | 'none'
  | 'ignored-qcode'
  | 'border-closure-unsupported'

export type ExtractedGeometry =
  | {
      parser: 'circle'
      coords: []
      center: LatLon
      radius_m: number
    }
  | {
      parser: Exclude<GeometryParserType, 'circle'>
      coords: LatLon[]
      center: null
      radius_m: null
    }

export class NotamGeometry {
  constructor(private readonly classifier: NotamClassifier) {}

  private textUsesBorderClosure(text?: string | null): boolean {
    const value = String(text ?? '').toUpperCase()

    if (!value) return false

    return (
      value.includes('SEGUINDO TODA FAIXA DE FRONTEIRA TERRESTRE') ||
      value.includes('SEGUINDO A FRONTEIRA TERRESTRE') ||
      value.includes('SEGUINDO A FRONTEIRA') ||
      value.includes('FAIXA DE FRONTEIRA') ||
      value.includes('DENTRO DO TERRITORIO NACIONAL') ||
      value.includes('ALONG THE BORDER') ||
      value.includes('ALONG THE INTERNATIONAL BORDER')
    )
  }

  private pushUniqueCoord(coords: LatLon[], coord: LatLon) {
    if (!isFiniteCoord(coord)) return

    const last = coords[coords.length - 1]
    if (last && last[0] === coord[0] && last[1] === coord[1]) {
      return
    }

    coords.push(coord)
  }

  private closeRingIfNeeded(coords: LatLon[]): LatLon[] {
    if (coords.length < 3) return coords

    const first = coords[0]
    const last = coords[coords.length - 1]

    if (first[0] !== last[0] || first[1] !== last[1]) {
      return [...coords, first]
    }

    return coords
  }

  private geoJsonCoordsToLatLon(coords: unknown[]): LatLon[] {
    const result: LatLon[] = []

    for (const point of coords) {
      if (!Array.isArray(point) || point.length < 2) continue

      const lon = Number(point[0])
      const lat = Number(point[1])

      this.pushUniqueCoord(result, [lat, lon])
    }

    return this.closeRingIfNeeded(result)
  }

  private parseGeoJsonLike(raw: string): LatLon[] {
    try {
      const parsed = JSON.parse(raw)

      if (
        parsed?.type === 'Polygon' &&
        Array.isArray(parsed.coordinates?.[0])
      ) {
        return this.geoJsonCoordsToLatLon(parsed.coordinates[0])
      }

      if (
        parsed?.type === 'MultiPolygon' &&
        Array.isArray(parsed.coordinates?.[0]?.[0])
      ) {
        return this.geoJsonCoordsToLatLon(parsed.coordinates[0][0])
      }

      if (Array.isArray(parsed?.coordinates?.[0])) {
        return this.geoJsonCoordsToLatLon(parsed.coordinates[0])
      }

      return []
    } catch {
      return []
    }
  }

  private parseWktRing(text: string): LatLon[] {
    const coords: LatLon[] = []

    for (const part of text.split(',')) {
      const pair = part.trim().split(/\s+/)
      if (pair.length < 2) continue

      const lon = Number(pair[0])
      const lat = Number(pair[1])

      this.pushUniqueCoord(coords, [lat, lon])
    }

    return this.closeRingIfNeeded(coords)
  }

  private parseWktPolygon(raw: string): LatLon[] {
    const text = raw.trim()

    const polygonMatch = text.match(/^POLYGON\s*\(\((.+)\)\)$/i)
    if (polygonMatch) {
      return this.parseWktRing(polygonMatch[1])
    }

    const multiPolygonMatch = text.match(/^MULTIPOLYGON\s*\(\(\((.+?)\)\)\)/i)
    if (multiPolygonMatch) {
      return this.parseWktRing(multiPolygonMatch[1])
    }

    return []
  }

  private parseCompactDmsToken(token: string): LatLon | null {
    const cleaned = token.trim().toUpperCase().replace(/\//g, '')

    const match = cleaned.match(
      /^(\d{2})(\d{2})(\d{2}(?:\.\d+)?)([NS])(\d{3})(\d{2})(\d{2}(?:\.\d+)?)([EW])$/,
    )

    if (!match) return null

    const lat = dmsToDecimal(
      Number(match[1]),
      Number(match[2]),
      Number(match[3]),
      match[4],
    )

    const lon = dmsToDecimal(
      Number(match[5]),
      Number(match[6]),
      Number(match[7]),
      match[8],
    )

    const coord: LatLon = [lat, lon]
    return isFiniteCoord(coord) ? coord : null
  }

  private normalizeForeignDms(raw: string): string {
    const normalizado = raw
      .replace(
        /\b([NS])\s?(\d{6})(?:[.,](\d+))?\s*([EW])\s?(\d{7})(?:[.,](\d+))?\b/gi,
        (
          _,
          latH: string,
          lat: string,
          latD: string | undefined,
          lonH: string,
          lon: string,
          lonD: string | undefined,
        ) =>
          `${lat}${latD ? `.${latD}` : ''}${latH}${lon}${lonD ? `.${lonD}` : ''}${lonH}`,
      )
      .replace(/\b(\d{6}(?:\.\d+)?[NS])\s+(\d{7}(?:\.\d+)?[EW])\b/gi, '$1$2')
      .replace(/(\d{6}(?:\.\d+)?[NS])\s+\/\s*(\d{7})/gi, '$1/$2')
      .replace(/(\d{6}(?:\.\d+)?[NS])\s*\/\s+(\d{7})/gi, '$1/$2')

    if (/\d{6}(?:\.\d+)?[NS]/i.test(normalizado)) return normalizado
    return normalizado.replace(
      /\b(\d{4})([NS])\s?[/,]?\s?(\d{5})([EW])\b/gi,
      '$100$2$300$4',
    )
  }

  private parseTextCircle(
    raw: string,
  ): { center: LatLon; radius_m: number } | null {
    const texto = this.normalizeForeignDms(
      raw.toUpperCase().replace(/\s+/g, ' '),
    )
    const coord =
      '(?<lat>\\d{6}(?:\\.\\d+)?[NS])\\s?\\/?\\s?(?<lon>\\d{7}(?:\\.\\d+)?[EW])'
    const raio = '(?<r>\\d+(?:\\.\\d+)?)\\s?(?<u>NM|KM)'
    const padroes = [
      `${raio} RADIUS (?:CIRCLE )?(?:OF|(?:CENTERED|CENTRED) ON)(?: PSN)? ${coord}`,
      `(?:RADIUS|RDO|RADIO)(?: OF)?:? ${raio} (?:CENTERED |CENTRED )?(?:CENTRE|CENTER|ON|AROUND)?(?: PSN)? ?${coord}`,
      `CIRCLE (?:OF )?${raio} (?:OF )?RADIUS (?:WITH )?CENT(?:ER|RE)(?: IN| ON)?:? ${coord}`,
      `${coord}[^.]{0,20}?(?:RADIUS|RDO|RADIO):? ${raio}`,
    ]

    for (const padrao of padroes) {
      const g = texto.match(new RegExp(padrao))?.groups
      if (!g) continue
      const center = this.parseCompactDmsToken(`${g.lat}${g.lon}`)
      const valor = Number(g.r)
      if (!center || !(valor > 0)) continue
      return {
        center,
        radius_m: g.u === 'KM' ? valor * 1000 : valor * NM_TO_M,
      }
    }

    return null
  }

  private parseDmsSequence(raw: string): LatLon[] {
    const normalized = this.normalizeForeignDms(raw)
      .replace(/,/g, ' ')
      .replace(/;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()

    const matches =
      normalized.match(/\d{6}(?:\.\d+)?[NS]\/?\d{7}(?:\.\d+)?[EW]/gi) ?? []

    const coords: LatLon[] = []

    for (const token of matches) {
      const coord = this.parseCompactDmsToken(token)
      if (coord) {
        this.pushUniqueCoord(coords, coord)
      }
    }

    return this.closeRingIfNeeded(coords)
  }

  private parseGeoCircle(
    raw?: string | null,
  ): { center: LatLon; radius_m: number } | null {
    const value = String(raw ?? '')
      .trim()
      .toUpperCase()
    if (!value) return null

    const match = value.match(
      /^(\d{2})(\d{2})([NS])(\d{3})(\d{2})([EW])(\d{3})$/,
    )

    if (!match) return null

    const latDeg = Number(match[1])
    const latMin = Number(match[2])
    const latHem = match[3]
    const lonDeg = Number(match[4])
    const lonMin = Number(match[5])
    const lonHem = match[6]
    const radiusNm = Number(match[7])

    const lat = (latDeg + latMin / 60) * (latHem === 'S' ? -1 : 1)
    const lon = (lonDeg + lonMin / 60) * (lonHem === 'W' ? -1 : 1)
    const radius_m = radiusNm * NM_TO_M

    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      !Number.isFinite(radius_m)
    ) {
      return null
    }

    return {
      center: [lat, lon],
      radius_m,
    }
  }

  private toDegrees(value: number): number {
    return (value * 180) / Math.PI
  }

  private normalizeBearing(value: number): number {
    let result = value % 360
    if (result < 0) result += 360
    return result
  }

  private bearingFromCenter(center: LatLon, point: LatLon): number {
    const lat1 = toRadians(center[0])
    const lon1 = toRadians(center[1])
    const lat2 = toRadians(point[0])
    const lon2 = toRadians(point[1])

    const y = Math.sin(lon2 - lon1) * Math.cos(lat2)
    const x =
      Math.cos(lat1) * Math.sin(lat2) -
      Math.sin(lat1) * Math.cos(lat2) * Math.cos(lon2 - lon1)

    return this.normalizeBearing(this.toDegrees(Math.atan2(y, x)))
  }

  private destinationPoint(
    center: LatLon,
    bearingDeg: number,
    distanceMeters: number,
  ): LatLon {
    const angularDistance = distanceMeters / EARTH_RADIUS_M
    const bearing = toRadians(bearingDeg)

    const lat1 = toRadians(center[0])
    const lon1 = toRadians(center[1])

    const sinLat1 = Math.sin(lat1)
    const cosLat1 = Math.cos(lat1)
    const sinAd = Math.sin(angularDistance)
    const cosAd = Math.cos(angularDistance)

    const lat2 = Math.asin(
      sinLat1 * cosAd + cosLat1 * sinAd * Math.cos(bearing),
    )

    const lon2 =
      lon1 +
      Math.atan2(
        Math.sin(bearing) * sinAd * cosLat1,
        cosAd - sinLat1 * Math.sin(lat2),
      )

    return [this.toDegrees(lat2), this.toDegrees(lon2)]
  }

  private interpolateArcPoints(
    center: LatLon,
    radiusMeters: number,
    startPoint: LatLon,
    endPoint: LatLon,
    clockwise: boolean,
    steps = 48,
  ): LatLon[] {
    const startBearing = this.bearingFromCenter(center, startPoint)
    const endBearing = this.bearingFromCenter(center, endPoint)

    let sweep: number

    if (clockwise) {
      sweep = endBearing - startBearing
      if (sweep < 0) sweep += 360
    } else {
      sweep = startBearing - endBearing
      if (sweep < 0) sweep += 360
    }

    if (sweep === 0) {
      sweep = 360
    }

    const result: LatLon[] = []

    for (let i = 1; i < steps; i++) {
      const fraction = i / steps
      const bearing = clockwise
        ? startBearing + sweep * fraction
        : startBearing - sweep * fraction

      result.push(
        this.destinationPoint(
          center,
          this.normalizeBearing(bearing),
          radiusMeters,
        ),
      )
    }

    return result
  }

  private parseTextEWithArcs(raw: string): LatLon[] {
    const text = String(raw ?? '')
      .toUpperCase()
      .replace(/\s+/g, ' ')
      .trim()

    if (!text) return []

    const allCoordTokens =
      text.match(/\d{6}(?:\.\d+)?[NS]\/?\d{7}(?:\.\d+)?[EW]/gi) ?? []

    if (allCoordTokens.length < 3) {
      return []
    }

    const parsedCoords = allCoordTokens
      .map((token) => this.parseCompactDmsToken(token))
      .filter((coord): coord is LatLon => !!coord)

    if (parsedCoords.length < 3) {
      return []
    }

    const arcRegex =
      /AO LONGO DE UM ARCO NO SENTIDO (HORARIO|ANTI-HORARIO) DE ([\d.,]+)\s*NM DE RAIO COM CENTRO EM (\d{6}(?:\.\d+)?[NS]\/?\d{7}(?:\.\d+)?[EW])/gi

    const arcMatches = [...text.matchAll(arcRegex)]

    if (!arcMatches.length) {
      return this.closeRingIfNeeded(parsedCoords)
    }

    const finalCoords: LatLon[] = []
    let coordIndex = 0

    this.pushUniqueCoord(finalCoords, parsedCoords[coordIndex++])

    for (const arcMatch of arcMatches) {
      const direction = arcMatch[1]
      const radiusNm = Number(String(arcMatch[2]).replace(',', '.'))
      const centerToken = arcMatch[3]
      const center = this.parseCompactDmsToken(centerToken)

      if (!center || !Number.isFinite(radiusNm)) {
        continue
      }

      if (coordIndex >= parsedCoords.length) break
      const arcStart = parsedCoords[coordIndex++]
      this.pushUniqueCoord(finalCoords, arcStart)

      if (coordIndex >= parsedCoords.length) break
      const arcEnd = parsedCoords[coordIndex++]

      const arcPoints = this.interpolateArcPoints(
        center,
        radiusNm * NM_TO_M,
        arcStart,
        arcEnd,
        direction === 'HORARIO',
        48,
      )

      for (const point of arcPoints) {
        this.pushUniqueCoord(finalCoords, point)
      }

      this.pushUniqueCoord(finalCoords, arcEnd)
    }

    while (coordIndex < parsedCoords.length) {
      this.pushUniqueCoord(finalCoords, parsedCoords[coordIndex++])
    }

    return this.closeRingIfNeeded(finalCoords)
  }

  extractGeometryFromItem(item: AiswebItemModel): ExtractedGeometry {
    if (this.classifier.isIgnoredQCode(item.cod)) {
      return {
        parser: 'ignored-qcode',
        coords: [],
        center: null,
        radius_m: null,
      }
    }

    const textE = String(item.e ?? '').trim()
    const geo = String(item.geo ?? '').trim()

    if (textE) {
      if (this.textUsesBorderClosure(textE)) {
        console.log(
          '[NOTAM] geometria depende de fechamento por fronteira terrestre',
        )
        return {
          parser: 'border-closure-unsupported',
          coords: [],
          center: null,
          radius_m: null,
        }
      }

      const textArcCoords = this.parseTextEWithArcs(textE)
      if (textArcCoords.length >= 4) {
        return {
          parser: 'textE-dms',
          coords: textArcCoords,
          center: null,
          radius_m: null,
        }
      }

      const textCoords = this.parseDmsSequence(textE)
      if (textCoords.length >= 4) {
        return {
          parser: 'textE-dms',
          coords: textCoords,
          center: null,
          radius_m: null,
        }
      }

      const textCircle =
        item.fonte === 'FAA' ? this.parseTextCircle(textE) : null
      if (textCircle) {
        return {
          parser: 'circle',
          coords: [],
          center: textCircle.center,
          radius_m: textCircle.radius_m,
        }
      }
    }

    if (geo) {
      const geoJsonCoords = this.parseGeoJsonLike(geo)
      if (geoJsonCoords.length >= 4) {
        return {
          parser: 'geojson',
          coords: geoJsonCoords,
          center: null,
          radius_m: null,
        }
      }

      const wktCoords = this.parseWktPolygon(geo)
      if (wktCoords.length >= 4) {
        return {
          parser: 'wkt',
          coords: wktCoords,
          center: null,
          radius_m: null,
        }
      }

      const dmsCoords = this.parseDmsSequence(geo)
      if (dmsCoords.length >= 4) {
        return {
          parser: 'geo-dms',
          coords: dmsCoords,
          center: null,
          radius_m: null,
        }
      }

      const circle = this.parseGeoCircle(geo)
      if (circle) {
        return {
          parser: 'circle',
          coords: [],
          center: circle.center,
          radius_m: circle.radius_m,
        }
      }
    }

    return {
      parser: 'none',
      coords: [],
      center: null,
      radius_m: null,
    }
  }
}
