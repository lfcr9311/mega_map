import type {
  AeroportoModel,
  LatLon,
  RotaRplModel,
  RotaPeriodoModel,
  WaypointModel,
} from '../../models/notams/aisweb-response.model'
import {
  EARTH_RADIUS_M,
  NM_TO_M,
  isFiniteCoord,
  toRadians,
  normalizeIdent,
} from './primitives'
import type { NavGraph } from '../../nav/graph/nav-graph'

export type RplFlightDbRow = {
  id: string
  flightNumber: string
  equipment: string | null
  startDate: Date | string | null
  endDate: Date | string | null
  isMonday: boolean
  isTuesday: boolean
  isWednesday: boolean
  isThursday: boolean
  isFriday: boolean
  isSaturday: boolean
  isSunday: boolean
  departure: string
  arrival: string
  eobt: string | null
  speed: string | null
  flightLevel: string | null
  route: string | null
  eet: string | null
  remarks: string | null
  originalLine: string | null
}

export class RplParser {
  buildGraphMaps(graph: NavGraph, row: RplFlightDbRow) {
    const airportMap = new Map<string, AeroportoModel>()
    const waypointMap = new Map<string, WaypointModel>()

    const addAirport = (icao: string) => {
      const node = graph.byIcao.get(icao)
      if (node === undefined) return null
      airportMap.set(icao, {
        icao,
        latitude: graph.lats[node],
        longitude: graph.lons[node],
      } as AeroportoModel)
      return node
    }

    const origem = normalizeIdent(row.departure)
    const start = addAirport(origem)
    addAirport(normalizeIdent(row.arrival))

    let near: [number, number] | null =
      start === null ? null : graph.coord(start)
    const tokens = this.cleanupRouteTokens(
      String(row.route ?? '')
        .trim()
        .split(/\s+/)
        .filter(Boolean),
    )

    for (const token of tokens) {
      if (graph.hasAirway(token)) continue
      const node = graph.resolveIdent(token, near, true)
      if (node === null) {
        if (addAirport(token) !== null)
          near = graph.coord(graph.byIcao.get(token)!)
        continue
      }
      waypointMap.set(token, {
        ident: token,
        latitude: graph.lats[node],
        longitude: graph.lons[node],
      } as WaypointModel)
      near = graph.coord(node)
    }

    return { airportMap, waypointMap }
  }

  parseRplDbRow(
    row: RplFlightDbRow,
    airportMap: Map<string, AeroportoModel>,
    waypointMap: Map<string, WaypointModel>,
  ): RotaRplModel | null {
    const ident = normalizeIdent(row.flightNumber)
    const tipoAnv = this.cleanAircraftType(row.equipment ?? '')
    const origem = normalizeIdent(row.departure)
    const destino = normalizeIdent(row.arrival)
    const eobt = this.normalizeTime(row.eobt ?? '')
    const velocidade = normalizeIdent(row.speed ?? '')
    const nivel = this.extractFlightLevel(row.flightLevel ?? '')
    const rotaTextoOriginal = String(row.route ?? '').trim()
    const eet = this.normalizeTime(row.eet ?? '')

    if (!ident) return null
    if (!origem) return null
    if (!destino) return null
    if (!/^[A-Z]{4}$/.test(origem)) return null
    if (!/^[A-Z]{4}$/.test(destino)) return null

    const rotaTokens = this.cleanupRouteTokens(
      rotaTextoOriginal.split(/\s+/).filter(Boolean),
    )

    const pontos = this.resolveRoutePoints(
      origem,
      rotaTokens,
      destino,
      airportMap,
      waypointMap,
    )

    const coords = pontos.map(
      (point) => [point.latitude, point.longitude] as LatLon,
    )

    if (coords.length < 2) {
      return null
    }

    const totalDistanceNm = this.calculateTotalDistanceNm(coords)
    const eetMinutes = this.parseElapsedTimeToMinutes(row.eet ?? '')
    const speedKt = this.parseSpeedKt(velocidade)

    const totalFlightMinutes =
      eetMinutes > 0
        ? eetMinutes
        : speedKt > 0 && totalDistanceNm > 0
          ? Math.round((totalDistanceNm / speedKt) * 60)
          : 0

    const estimados = this.buildEstimatedPoints(
      pontos,
      eobt,
      totalFlightMinutes,
    )

    const eta =
      eobt && totalFlightMinutes > 0
        ? this.addMinutesToHhmm(eobt, totalFlightMinutes)
        : this.sumHhmm(eobt, eet)

    return {
      ident,
      tipo_anv: tipoAnv,
      nivel_voo: `${velocidade} ${nivel}`.trim(),
      origem,
      destino,
      eobt,
      eet,
      eta,
      rota_texto: rotaTokens.join(' '),
      linha_original: row.originalLine ?? '',
      coords_latlon: coords,
      estimados,
      periodo: this.buildRplPeriod(row),
      nivel_ft: this.flightLevelToFeet(nivel),
      duracao_min: totalFlightMinutes,
    }
  }

  private buildRplPeriod(row: RplFlightDbRow): RotaPeriodoModel {
    const toIsoDate = (value: Date | string | null) => {
      if (!value) return null
      const date = value instanceof Date ? value : new Date(value)
      return Number.isNaN(date.getTime())
        ? null
        : date.toISOString().slice(0, 10)
    }

    const flags = [
      row.isMonday,
      row.isTuesday,
      row.isWednesday,
      row.isThursday,
      row.isFriday,
      row.isSaturday,
      row.isSunday,
    ]

    return {
      inicio: toIsoDate(row.startDate),
      fim: toIsoDate(row.endDate),
      dias: flags.flatMap((ativo, index) => (ativo ? [index + 1] : [])),
    }
  }

  private flightLevelToFeet(nivel: string): number | null {
    const value = String(nivel ?? '')
      .trim()
      .toUpperCase()

    const altitude = value.match(/^A(\d{3})$/)
    if (altitude) return Number(altitude[1]) * 100

    const flightLevel = value.match(/^(?:F)?(\d{2,3})$/)
    if (flightLevel) return Number(flightLevel[1]) * 100

    return null
  }

  splitCsvLine(line: string): string[] {
    const result: string[] = []
    let current = ''
    let inQuotes = false

    for (let i = 0; i < line.length; i++) {
      const char = line[i]

      if (char === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"'
          i++
        } else {
          inQuotes = !inQuotes
        }
        continue
      }

      if (char === ',' && !inQuotes) {
        result.push(current)
        current = ''
        continue
      }

      current += char
    }

    result.push(current)
    return result
  }

  private parseRplCsvRows(csv: string): string[][] {
    const lines = csv
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)

    const rows: string[][] = []

    for (const line of lines) {
      const cols = this.splitCsvLineByDelimiter(line, ';')

      if (cols.length < 20) {
        continue
      }

      rows.push(cols)
    }

    return rows
  }

  private splitCsvLineByDelimiter(line: string, delimiter: string): string[] {
    const result: string[] = []
    let current = ''
    let inQuotes = false

    for (let i = 0; i < line.length; i++) {
      const char = line[i]

      if (char === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"'
          i++
        } else {
          inQuotes = !inQuotes
        }
        continue
      }

      if (char === delimiter && !inQuotes) {
        result.push(current.trim())
        current = ''
        continue
      }

      current += char
    }

    result.push(current.trim())
    return result
  }

  private parseRplCsvRow(
    row: string[],
    airportMap: Map<string, AeroportoModel>,
    waypointMap: Map<string, WaypointModel>,
  ): RotaRplModel | null {
    const ident = normalizeIdent(row[10])
    const tipoAnv = this.cleanAircraftType(row[11] ?? '')
    const origem = normalizeIdent(row[13])
    const eobt = this.normalizeTime(row[14] ?? '')
    const velocidade = normalizeIdent(row[15])
    const nivel = this.extractFlightLevel(row[16] ?? '')
    const rotaTextoOriginal = String(row[17] ?? '').trim()
    const destino = normalizeIdent(row[18])
    const eet = this.normalizeTime(row[19] ?? '')

    if (!ident) return null
    if (!origem) return null
    if (!destino) return null
    if (!/^[A-Z]{4}$/.test(origem)) return null
    if (!/^[A-Z]{4}$/.test(destino)) return null

    const rotaTokens = this.cleanupRouteTokens(
      rotaTextoOriginal.split(/\s+/).filter(Boolean),
    )

    const pontos = this.resolveRoutePoints(
      origem,
      rotaTokens,
      destino,
      airportMap,
      waypointMap,
    )

    const coords = pontos.map((p) => [p.latitude, p.longitude] as LatLon)
    const totalDistanceNm = this.calculateTotalDistanceNm(coords)
    const eetMinutes = this.parseHhmmToMinutes(eet)
    const speedKt = this.parseSpeedKt(velocidade)

    const totalFlightMinutes =
      eetMinutes > 0
        ? eetMinutes
        : speedKt > 0 && totalDistanceNm > 0
          ? Math.round((totalDistanceNm / speedKt) * 60)
          : 0

    const estimados = this.buildEstimatedPoints(
      pontos,
      eobt,
      totalFlightMinutes,
    )

    const eta =
      eobt && totalFlightMinutes > 0
        ? this.addMinutesToHhmm(eobt, totalFlightMinutes)
        : this.sumHhmm(eobt, eet)

    return {
      ident,
      tipo_anv: tipoAnv,
      nivel_voo: `${velocidade} ${nivel}`.trim(),
      origem,
      destino,
      eobt,
      eet,
      eta,
      rota_texto: rotaTokens.join(' '),
      linha_original: row.join(';'),
      coords_latlon: coords,
      estimados,
    }
  }

  private parseRplRecords(text: string): string[] {
    const lines = text.split(/\r?\n/)
    const registros: string[] = []
    let atual = ''

    for (const rawLine of lines) {
      const line = rawLine.replace(/\t/g, '    ').replace(/\s+$/, '')
      const trimmed = line.trim()

      if (!trimmed) continue
      if (this.shouldSkipRplLine(trimmed)) continue

      const isLinhaPrincipal =
        /^\d{6}\s+\d{6}\s+\d{7}\s+[A-Z]{2,3}\d{1,4}[A-Z]?\s+/i.test(trimmed)

      if (isLinhaPrincipal) {
        if (atual) {
          registros.push(atual)
        }
        atual = trimmed
        continue
      }

      if (atual) {
        atual += ` ${trimmed}`
      }
    }

    if (atual) {
      registros.push(atual)
    }

    return registros
  }

  private shouldSkipRplLine(line: string): boolean {
    const upper = line.toUpperCase()

    if (!upper) return true
    if (upper.includes('PLANOS DE VOO REPETITIVOS')) return true
    if (upper.includes('CLASSIFICA')) return true
    if (upper.startsWith('CIA:')) return true
    if (upper.includes('INÍCIO DE VALIDADE')) return true
    if (upper.includes('PAG.:')) return true
    if (upper.includes('VALIDO VALIDO DIAS OP')) return true
    if (upper.includes('DEST') && upper.includes('OBSERVACOES')) return true
    if (
      upper.includes('DESDE') &&
      upper.includes('ATE') &&
      upper.includes('EOBT')
    ) {
      return true
    }
    if (/^[-=]{3,}$/.test(upper)) return true

    return false
  }

  private parseRplRecord(
    registro: string,
    airportMap: Map<string, AeroportoModel>,
    waypointMap: Map<string, WaypointModel>,
  ): RotaRplModel | null {
    const partes = registro.split(/\s+/).filter(Boolean)
    if (partes.length < 8) return null

    const identInfo = this.extractFlightNumber(partes)
    if (!identInfo.ident || identInfo.index < 0) return null

    const tipoAnv =
      identInfo.index + 1 < partes.length
        ? this.cleanAircraftType(partes[identInfo.index + 1])
        : ''

    const adepInfo = this.findFirstAdep(partes, identInfo.index + 2)
    if (!adepInfo) return null

    const idxVel = partes.findIndex(
      (token, idx) => idx > adepInfo.index && /^N\d{4}$/i.test(token),
    )
    if (idxVel < 0) return null

    const velocidade = partes[idxVel].toUpperCase()
    const nivelVoo =
      idxVel + 1 < partes.length
        ? this.extractFlightLevel(partes[idxVel + 1])
        : ''
    const rotaInicio = idxVel + 2

    const destInfo = this.findDestinationFromTail(partes, rotaInicio)
    if (!destInfo) return null

    const rotaBruta = partes.slice(rotaInicio, destInfo.index)
    const rotaTokens = this.cleanupRouteTokens(rotaBruta)
    const pontos = this.resolveRoutePoints(
      adepInfo.icao,
      rotaTokens,
      destInfo.icao,
      airportMap,
      waypointMap,
    )
    const coords = pontos.map(
      (point) => [point.latitude, point.longitude] as LatLon,
    )
    const totalDistanceNm = this.calculateTotalDistanceNm(coords)
    const eetMinutes = this.parseHhmmToMinutes(destInfo.hora)
    const speedKt = this.parseSpeedKt(velocidade)

    const totalFlightMinutes =
      eetMinutes > 0
        ? eetMinutes
        : speedKt > 0 && totalDistanceNm > 0
          ? Math.round((totalDistanceNm / speedKt) * 60)
          : 0

    const estimados = this.buildEstimatedPoints(
      pontos,
      adepInfo.hora,
      totalFlightMinutes,
    )

    const eta =
      totalFlightMinutes > 0
        ? this.addMinutesToHhmm(adepInfo.hora, totalFlightMinutes)
        : this.sumHhmm(adepInfo.hora, destInfo.hora)

    return {
      ident: identInfo.ident,
      tipo_anv: tipoAnv,
      nivel_voo: `${velocidade} ${nivelVoo}`.trim(),
      origem: adepInfo.icao,
      destino: destInfo.icao,
      eobt: adepInfo.hora,
      eet: destInfo.hora,
      eta,
      rota_texto: rotaTokens.join(' '),
      linha_original: registro,
      coords_latlon: coords,
      estimados,
    }
  }

  private resolveRouteCoordinates(
    origem: string,
    rotaTokens: string[],
    destino: string,
    airportMap: Map<string, AeroportoModel>,
    waypointMap: Map<string, WaypointModel>,
  ): LatLon[] {
    const points = this.buildRoutePointSequence(
      origem,
      rotaTokens,
      destino,
      airportMap,
      waypointMap,
    )

    const coords: LatLon[] = []
    const seen = new Set<string>()

    for (const point of points) {
      const airport = airportMap.get(point)
      if (airport) {
        this.pushUniqueRouteCoord(coords, seen, [
          airport.latitude,
          airport.longitude,
        ])
        continue
      }

      const waypoint = waypointMap.get(point)
      if (waypoint) {
        this.pushUniqueRouteCoord(coords, seen, [
          waypoint.latitude,
          waypoint.longitude,
        ])
      }
    }

    return coords
  }

  private resolveRoutePoints(
    origem: string,
    rotaTokens: string[],
    destino: string,
    airportMap: Map<string, AeroportoModel>,
    waypointMap: Map<string, WaypointModel>,
  ): Array<{
    ident: string
    latitude: number
    longitude: number
  }> {
    const sequence = this.buildRoutePointSequence(
      origem,
      rotaTokens,
      destino,
      airportMap,
      waypointMap,
    )

    const points: Array<{
      ident: string
      latitude: number
      longitude: number
    }> = []
    const seen = new Set<string>()

    for (const ident of sequence) {
      const airport = airportMap.get(ident)
      if (airport) {
        this.pushUniqueRoutePoint(points, seen, {
          ident,
          latitude: airport.latitude,
          longitude: airport.longitude,
        })
        continue
      }

      const waypoint = waypointMap.get(ident)
      if (waypoint) {
        this.pushUniqueRoutePoint(points, seen, {
          ident,
          latitude: waypoint.latitude,
          longitude: waypoint.longitude,
        })
      }
    }

    return points
  }

  private pushUniqueRoutePoint(
    points: Array<{
      ident: string
      latitude: number
      longitude: number
    }>,
    seen: Set<string>,
    point: {
      ident: string
      latitude: number
      longitude: number
    },
  ) {
    if (!point.ident) return
    if (!Number.isFinite(point.latitude)) return
    if (!Number.isFinite(point.longitude)) return

    const key = `${point.ident}:${point.latitude.toFixed(6)},${point.longitude.toFixed(6)}`
    if (seen.has(key)) return

    seen.add(key)
    points.push(point)
  }

  private buildEstimatedPoints(
    points: Array<{
      ident: string
      latitude: number
      longitude: number
    }>,
    eobt: string,
    totalFlightMinutes: number,
  ): Array<{
    ident: string
    latitude: number
    longitude: number
    distancia_acumulada_nm: number
    tempo_acumulado_min: number
    estimado: string
  }> {
    if (!points.length) {
      return []
    }

    const distances: number[] = [0]
    let totalDistanceNm = 0

    for (let i = 1; i < points.length; i++) {
      const previous = points[i - 1]
      const current = points[i]

      const legDistanceNm = this.distanceNm(
        [previous.latitude, previous.longitude],
        [current.latitude, current.longitude],
      )

      totalDistanceNm += legDistanceNm
      distances.push(totalDistanceNm)
    }

    return points.map((point, index) => {
      const accumulatedDistance = distances[index] ?? 0

      const accumulatedMinutes =
        index === 0
          ? 0
          : totalDistanceNm > 0 && totalFlightMinutes > 0
            ? Math.round(
                (accumulatedDistance / totalDistanceNm) * totalFlightMinutes,
              )
            : 0

      return {
        ident: point.ident,
        latitude: point.latitude,
        longitude: point.longitude,
        distancia_acumulada_nm: Number(accumulatedDistance.toFixed(1)),
        tempo_acumulado_min: accumulatedMinutes,
        estimado: eobt ? this.addMinutesToHhmm(eobt, accumulatedMinutes) : '',
      }
    })
  }

  private calculateTotalDistanceNm(coords: LatLon[]): number {
    let total = 0

    for (let i = 1; i < coords.length; i++) {
      total += this.distanceNm(coords[i - 1], coords[i])
    }

    return total
  }

  private distanceNm(from: LatLon, to: LatLon): number {
    const lat1 = toRadians(from[0])
    const lon1 = toRadians(from[1])
    const lat2 = toRadians(to[0])
    const lon2 = toRadians(to[1])

    const dLat = lat2 - lat1
    const dLon = lon2 - lon1

    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2)

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
    const meters = EARTH_RADIUS_M * c

    return meters / NM_TO_M
  }

  private normalizeTime(value: string): string {
    const text = String(value ?? '').trim()
    if (!text) return ''

    const onlyDigits = text.replace(/\D/g, '')

    if (/^\d{4}$/.test(onlyDigits)) return onlyDigits
    if (/^\d{3}$/.test(onlyDigits)) return `0${onlyDigits}`
    if (/^\d{1,2}$/.test(onlyDigits)) return onlyDigits.padStart(4, '0')

    return text
  }

  private parseElapsedTimeToMinutes(value: string): number {
    const raw = String(value ?? '')
      .trim()
      .toUpperCase()

    if (!raw) {
      return 0
    }

    const cleaned = raw
      .replace(/UTC/g, '')
      .replace(/Z/g, '')
      .replace(/\s+/g, '')
      .replace(',', '.')
      .trim()

    const colonMatch = cleaned.match(/^(\d{1,2}):(\d{2})$/)
    if (colonMatch) {
      const hours = Number(colonMatch[1])
      const minutes = Number(colonMatch[2])

      if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return 0
      if (minutes < 0 || minutes > 59) return 0

      return hours * 60 + minutes
    }

    const hMatch = cleaned.match(/^(\d{1,2})H(\d{0,2})?M?$/)
    if (hMatch) {
      const hours = Number(hMatch[1])
      const minutes = hMatch[2] ? Number(hMatch[2]) : 0

      if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return 0
      if (minutes < 0 || minutes > 59) return 0

      return hours * 60 + minutes
    }

    const dotMatch = cleaned.match(/^(\d{1,2})\.(\d{2})$/)
    if (dotMatch) {
      const hours = Number(dotMatch[1])
      const minutes = Number(dotMatch[2])

      if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return 0
      if (minutes < 0 || minutes > 59) return 0

      return hours * 60 + minutes
    }

    const digits = cleaned.replace(/\D/g, '')

    if (!digits) {
      return 0
    }

    if (digits.length <= 2) {
      return Number(digits)
    }

    if (digits.length === 3) {
      const hours = Number(digits.slice(0, 1))
      const minutes = Number(digits.slice(1, 3))

      if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return 0
      if (minutes < 0 || minutes > 59) return 0

      return hours * 60 + minutes
    }

    if (digits.length === 4) {
      const hours = Number(digits.slice(0, 2))
      const minutes = Number(digits.slice(2, 4))

      if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return 0
      if (minutes < 0 || minutes > 59) return 0

      return hours * 60 + minutes
    }

    return 0
  }

  private parseHhmmToMinutes(value: string): number {
    const text = this.normalizeTime(value)

    if (!/^\d{4}$/.test(text)) {
      return 0
    }

    const hours = Number(text.slice(0, 2))
    const minutes = Number(text.slice(2, 4))

    if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return 0
    if (minutes < 0 || minutes > 59) return 0

    return hours * 60 + minutes
  }

  private addMinutesToHhmm(value: string, minutesToAdd: number): string {
    const normalized = this.normalizeTime(value)

    if (!/^\d{4}$/.test(normalized)) {
      return ''
    }

    const base = this.parseHhmmToMinutes(normalized)
    const total = (((base + minutesToAdd) % 1440) + 1440) % 1440
    const hours = Math.floor(total / 60)
    const minutes = total % 60

    return `${String(hours).padStart(2, '0')}${String(minutes).padStart(2, '0')}`
  }

  private parseSpeedKt(value: string): number {
    const text = String(value ?? '')
      .trim()
      .toUpperCase()
    if (!text) return 0

    const nMatch = text.match(/^N(\d{4})$/)
    if (nMatch) return Number(nMatch[1])

    const plain = text.match(/^(\d{3,4})$/)
    if (plain) return Number(plain[1])

    return 0
  }

  private buildRoutePointSequence(
    origem: string,
    rotaTokens: string[],
    destino: string,
    airportMap: Map<string, AeroportoModel>,
    waypointMap: Map<string, WaypointModel>,
  ): string[] {
    const points: string[] = []

    this.pushUniquePoint(points, origem)

    for (const token of rotaTokens) {
      if (airportMap.has(token) || waypointMap.has(token)) {
        this.pushUniquePoint(points, token)
      }
    }

    this.pushUniquePoint(points, destino)

    return points
  }

  private pushUniquePoint(points: string[], value: string) {
    const normalized = normalizeIdent(value)
    if (!normalized) return
    if (points[points.length - 1] === normalized) return
    points.push(normalized)
  }

  private pushUniqueRouteCoord(
    coords: LatLon[],
    seen: Set<string>,
    coord: LatLon,
  ) {
    if (!isFiniteCoord(coord)) return

    const key = `${coord[0].toFixed(6)},${coord[1].toFixed(6)}`
    if (seen.has(key)) return

    seen.add(key)
    coords.push(coord)
  }

  private findFirstAdep(
    partes: string[],
    startIndex: number,
  ): { icao: string; hora: string; index: number } | null {
    for (let i = startIndex; i < partes.length; i++) {
      const found = this.extractIcaoWithTime(partes[i])
      if (found) {
        return {
          ...found,
          index: i,
        }
      }
    }

    return null
  }

  private findDestinationFromTail(
    partes: string[],
    routeStartIndex: number,
  ): { icao: string; hora: string; index: number } | null {
    for (let i = partes.length - 1; i >= routeStartIndex; i--) {
      const found = this.extractIcaoWithTime(partes[i])
      if (found) {
        const prev = i > 0 ? partes[i - 1].trim().toUpperCase() : ''
        const next =
          i + 1 < partes.length ? partes[i + 1].trim().toUpperCase() : ''

        if (prev.startsWith('EET/')) continue
        if (next.startsWith('EET/')) continue

        return {
          ...found,
          index: i,
        }
      }
    }

    return null
  }

  private extractIcaoWithTime(
    token: string,
  ): { icao: string; hora: string } | null {
    const t = token.trim().toUpperCase()
    const match = t.match(/^([A-Z]{4})(\d{4})$/)
    if (!match) return null

    return {
      icao: match[1],
      hora: match[2],
    }
  }

  private extractFlightLevel(token: string): string {
    const t = String(token ?? '')
      .trim()
      .toUpperCase()

    if (!t) return ''

    if (/^\d{2,4}$/.test(t)) {
      return t
    }

    const matchF = t.match(/^F(\d{3,4})$/)
    if (matchF) return matchF[1]

    const matchNF = t.match(/[NF]\d{4}F(\d{3,4})/)
    if (matchNF) return matchNF[1]

    return t
  }

  private extractFlightNumber(partes: string[]): {
    ident: string
    index: number
  } {
    for (let i = 0; i < partes.length; i++) {
      const t = String(partes[i]).trim().toUpperCase()

      if (/^[A-Z]{2,3}\d{4}[A-Z]?$/.test(t)) {
        return { ident: t, index: i }
      }
    }

    return { ident: '', index: -1 }
  }

  private cleanAircraftType(token: string): string {
    const t = String(token).trim().toUpperCase()
    if (t.includes('/')) {
      return t.split('/', 1)[0]
    }
    return t
  }

  private isAirwayToken(token: string): boolean {
    return /^[A-Z]{1,3}\d{1,4}[A-Z]?$/.test(token)
  }

  private isValidRouteToken(token: string): boolean {
    if (!token) return false
    if (
      token === 'DCT' ||
      token === 'IFR' ||
      token === 'VFR' ||
      token === 'C' ||
      token === 'NIL'
    ) {
      return false
    }
    if (/^N\d{4}$/i.test(token)) return false
    if (/^K\d{4}$/i.test(token)) return false
    if (/^M\d{3}$/i.test(token)) return false
    if (/^F\d{3,4}$/i.test(token)) return false
    if (/^A\d{3,4}$/i.test(token)) return false
    if (/^S\d{3,4}$/i.test(token)) return false
    if (/^\d{2,4}$/.test(token)) return false
    if (/^[A-Z]{4}\d{4}$/.test(token)) return false
    if (this.isAirwayToken(token)) return false
    if (/^EQPT$/i.test(token)) return false
    if (/^PBN$/i.test(token)) return false
    if (/^EET$/i.test(token)) return false
    if (/^DOF$/i.test(token)) return false
    if (/^STS$/i.test(token)) return false
    if (/^RMK$/i.test(token)) return false
    if (/^REG$/i.test(token)) return false
    if (/^SEL$/i.test(token)) return false
    if (/^OPR$/i.test(token)) return false
    if (/^ORGN$/i.test(token)) return false
    if (/^RALT$/i.test(token)) return false
    if (/^TALT$/i.test(token)) return false
    if (/^CODE$/i.test(token)) return false
    if (/^NAV$/i.test(token)) return false
    if (/^COM$/i.test(token)) return false
    if (/^DAT$/i.test(token)) return false
    if (/^SUR$/i.test(token)) return false
    if (/^DEP$/i.test(token)) return false
    if (/^DEST$/i.test(token)) return false
    if (/^ALTN$/i.test(token)) return false
    if (/^TYP$/i.test(token)) return false
    if (/^RIF$/i.test(token)) return false
    if (/^EQPT\/.+/i.test(token)) return false
    if (/^PBN\/.+/i.test(token)) return false
    if (/^EET\/.+/i.test(token)) return false
    if (/^STS\/.+/i.test(token)) return false
    if (/^RMK\/.+/i.test(token)) return false
    if (/^DOF\/.+/i.test(token)) return false
    return true
  }

  private cleanupRouteTokens(tokens: string[]): string[] {
    const result: string[] = []

    for (const raw of tokens) {
      const token = normalizeIdent(raw)
      if (!token) continue

      const normalized = token.replace(/[.,;]+$/g, '')

      if (normalized.includes('/')) {
        const left = normalized.split('/', 1)[0]
        if (this.isValidRouteToken(left)) {
          result.push(left)
        }
        continue
      }

      if (this.isValidRouteToken(normalized)) {
        result.push(normalized)
      }
    }

    return result
  }

  private sumHhmm(hora1: string, hora2: string): string {
    if (!hora1 || !hora2) return ''
    if (!/^\d{4}$/.test(hora1)) return ''
    if (!/^\d{4}$/.test(hora2)) return ''

    const h1 = Number(hora1.slice(0, 2))
    const m1 = Number(hora1.slice(2))
    const h2 = Number(hora2.slice(0, 2))
    const m2 = Number(hora2.slice(2))

    const total = (h1 * 60 + m1 + h2 * 60 + m2) % (24 * 60)
    const hh = Math.floor(total / 60)
    const mm = total % 60

    return `${String(hh).padStart(2, '0')}${String(mm).padStart(2, '0')}`
  }
}
