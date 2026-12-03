import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { haversineKm, LatLon, roundHalfEven } from '../../geo'
import { cmp } from '../../graph/nav-graph'
import type { Direction, NavAirport, NavAirwayLeg, NavBuildOptions, NavBuildResult, NavSource } from '../nav-source'

const WFS = 'https://geoaisweb.decea.mil.br/geoserver/ICA/ows?service=WFS&version=1.0.0&request=GetFeature'

const FIX_MATCH_DEG = 0.05

const DIRECTION: Record<string, Direction> = { BOTH: '', FORWARD: '>', BACKWARD: '<' }

type Feature = { geometry?: { type: string; coordinates: any } | null; properties?: Record<string, any> }

function wfsUrl(envName: string, typeName: string): string {
  const url = process.env[envName] || `${WFS}&typeName=${typeName}`
  return /outputFormat=/i.test(url) ? url : `${url}&outputFormat=application/json&srsName=EPSG:4326`
}

async function fetchFeatures(url: string): Promise<Feature[]> {
  const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(120_000) })
  if (!response.ok) throw new Error(`Erro HTTP ${response.status} em ${url}`)
  const body = (await response.json()) as { features?: Feature[] }
  if (!Array.isArray(body.features)) throw new Error(`Resposta sem features em ${url}`)
  return body.features
}

function lineEnds(feature: Feature): [LatLon, LatLon] | null {
  const g = feature.geometry
  if (!g) return null
  const line = g.type === 'MultiLineString' ? g.coordinates.flat() : g.type === 'LineString' ? g.coordinates : null
  if (!line || line.length < 2) return null
  const [lon0, lat0] = line[0]
  const [lon1, lat1] = line[line.length - 1]
  return [[lat0, lon0], [lat1, lon1]]
}

export class DeceaNavSource implements NavSource {
  readonly id = 'decea'
  readonly label = 'DECEA'
  readonly description = 'Geoserver DECEA: aerovias oficiais do Brasil, sem SID/STAR'

  async build(options: NavBuildOptions): Promise<NavBuildResult> {
    options.log('baixando aerovias, waypoints, VOR e NDB do geoserver do DECEA')
    const [alta, baixa, waypoints, vors, ndbs] = await Promise.all([
      fetchFeatures(wfsUrl('AEROVIAS_ALTA_URL', 'ICA:vw_aerovia_alta_v2')),
      fetchFeatures(wfsUrl('AEROVIAS_BAIXA_URL', 'ICA:vw_aerovia_baixa_v2')),
      fetchFeatures(wfsUrl('WAYPOINTS_WFS_URL', 'ICA:waypoint')),
      fetchFeatures(wfsUrl('VOR_WFS_URL', 'ICA:vor')),
      fetchFeatures(wfsUrl('NDB_WFS_URL', 'ICA:ndb')),
    ])

    const fixes = new Map<string, LatLon[]>()
    const addFix = (ident: unknown, lat: unknown, lon: unknown) => {
      const key = String(ident ?? '').trim().toUpperCase()
      if (!key || !Number.isFinite(lat) || !Number.isFinite(lon)) return
      const list = fixes.get(key)
      if (list) list.push([lat as number, lon as number])
      else fixes.set(key, [[lat as number, lon as number]])
    }
    for (const { properties: p = {} } of [...waypoints, ...vors]) addFix(p.ident, p.latitude, p.longitude)
    for (const { properties: p = {} } of ndbs) addFix(p.codeid, p.geolat, p.geolong)

    const place = (ident: string, end: LatLon): LatLon => {
      let best = end
      let bestD = FIX_MATCH_DEG
      for (const c of fixes.get(ident) ?? []) {
        const d = Math.hypot(c[0] - end[0], c[1] - end[1])
        if (d < bestD) {
          best = c
          bestD = d
        }
      }
      return best
    }

    const airways: NavAirwayLeg[] = []
    let cycle = ''
    let oneWay = 0
    for (const feature of [...alta, ...baixa]) {
      const p = feature.properties ?? {}
      const name = String(p.text_designator ?? '').trim().toUpperCase()
      const from = String(p.from_fix_ident ?? '').trim().toUpperCase()
      const to = String(p.to_fix_ident ?? '').trim().toUpperCase()
      const ends = lineEnds(feature)
      if (!name || !from || !to || !ends) continue
      const a = place(from, ends[0])
      const b = place(to, ends[1])
      const direction = DIRECTION[String(p.direction ?? 'BOTH').toUpperCase()] ?? ''
      if (direction) oneWay += 1
      if (String(p.emenda ?? '') > cycle) cycle = String(p.emenda)
      airways.push({
        airway: name,
        from,
        from_lat: roundHalfEven(a[0], 5),
        from_lon: roundHalfEven(a[1], 5),
        to,
        to_lat: roundHalfEven(b[0], 5),
        to_lon: roundHalfEven(b[1], 5),
        km: roundHalfEven(haversineKm(a[0], a[1], b[0], b[1]), 3),
        direction,
      })
    }
    if (!airways.length) throw new Error('decea: nenhuma aerovia recebida do geoserver')
    options.log(`${airways.length} pernas de aerovia | ${fixes.size} fixos | ${oneWay} de sentido unico`)

    return {
      data: {
        airports: parseAirports(await readFile(join(options.dataDir, 'airports.csv'), 'utf-8')),
        runways: {},
        airways,
        sids: {},
        stars: {},
        approaches: {},
      },
      cycle: cycle.replace(/Z$/, '') || null,
      directions: { source: 'geoserver DECEA', segments: airways.length, one_way: oneWay },
    }
  }
}

function parseAirports(csv: string): NavAirport[] {
  const [header, ...lines] = csv.split(/\r?\n/).filter((line) => line.trim())
  const cols = header.split(',')
  const iIdent = cols.indexOf('ident')
  const iLat = cols.indexOf('latitude_deg')
  const iLon = cols.indexOf('longitude_deg')
  const out = new Map<string, NavAirport>()
  for (const line of lines) {
    const c = line.split(',')
    const icao = (c[iIdent] ?? '').trim().toUpperCase()
    const lat = Number(c[iLat])
    const lon = Number(c[iLon])
    if (/^[A-Z0-9]{4}$/.test(icao) && Number.isFinite(lat) && Number.isFinite(lon) && !out.has(icao)) {
      out.set(icao, { icao, lat: roundHalfEven(lat, 5), lon: roundHalfEven(lon, 5) })
    }
  }
  return [...out.values()].sort((a, b) => cmp(a.icao, b.icao))
}
