import { join } from 'node:path'
import { haversineKm, roundHalfEven } from '../../geo'
import { cmp } from '../../graph/nav-graph'
import { fetchSegments } from '../../build/eaip'
import type {
  NavAirport, NavAirwayLeg, NavBuildOptions, NavBuildResult, NavData, NavProcedure, NavRunway, NavSource,
} from '../nav-source'
import { FmsDatabase, Procedure } from './fms-database'

const round5 = (v: number) => roundHalfEven(v, 5)

function rwyIdent(bearing: number | null): string {
  if (!bearing) return ''
  return String(roundHalfEven(bearing / 10) || 36).padStart(2, '0')
}

function groupProcedures(procedures: Iterable<Procedure>): Record<string, NavProcedure[]> {
  const out: Record<string, NavProcedure[]> = {}
  for (const p of procedures) {
    const points = p.legs
      .filter((leg) => leg.fix)
      .map((leg) => ({
        ident: leg.fix!.ident,
        lat: round5(leg.fix!.lat),
        lon: round5(leg.fix!.lon),
        path_term: leg.pathTerm,
        altitude_ft: leg.altitudeFt ?? 0,
        alt_desc: leg.altDesc,
      }))
    if (points.length < 2) continue
    ;(out[p.airport] ??= []).push({ name: p.name, transition: p.transition, points })
  }
  return out
}

export function extractFmsData(db: FmsDatabase): NavData {
  const airports: NavAirport[] = db.airports
    .map((a) => ({ icao: a.icao, lat: round5(a.lat), lon: round5(a.lon) }))
    .sort((a, b) => cmp(a.icao, b.icao))

  const runways: Record<string, NavRunway[]> = {}
  for (const a of db.airports) {
    const rs = db.runwaysOf(a)
    if (!rs.length) continue
    runways[a.icao] = rs.map((r) => ({
      ident: rwyIdent(r.bearing),
      bearing: roundHalfEven(r.bearing ?? 0, 1),
      length_ft: r.lengthFt,
      elevation_ft: r.elevationFt,
    }))
  }

  const airways: NavAirwayLeg[] = []
  for (const leg of db.airways()) {
    airways.push({
      airway: leg.airway,
      from: leg.frm.ident,
      from_lat: round5(leg.frm.lat),
      from_lon: round5(leg.frm.lon),
      to: leg.to.ident,
      to_lat: round5(leg.to.lat),
      to_lon: round5(leg.to.lon),
      km: roundHalfEven(haversineKm(leg.frm.lat, leg.frm.lon, leg.to.lat, leg.to.lon), 3),
    })
  }

  return {
    airports,
    runways,
    airways,
    sids: groupProcedures(db.sids()),
    stars: groupProcedures(db.stars()),
    approaches: groupProcedures(db.approaches()),
  }
}

export class FmsNavSource implements NavSource {
  readonly id = 'fms'
  readonly label = 'FMS'
  readonly description = 'Banco FMS Thales (.S01): mundial, com SID/STAR e pistas'

  async build(options: NavBuildOptions): Promise<NavBuildResult> {
    const cycle = options.cycle
    if (!cycle) throw new Error('fms: informe --cycle (ex.: 2610)')
    const zip = options.zip ?? join(options.dataDir, 'cycles', cycle, 'FMS_ciclo.zip')

    options.log(`lendo banco binario: ${zip}`)
    const db = new FmsDatabase(zip)
    options.log(db.summary())
    const data = extractFmsData(db)

    if (!options.useAip) return { data, cycle }
    options.log('sentido das aerovias: eAIP DECEA, ENR 3.2')
    const aip = await fetchSegments(cycle, join(options.dataDir, 'cycles', cycle, 'eaip'), options.log)
    return {
      data,
      cycle,
      segments: aip.segments,
      directionsLabel: `eAIP DECEA ${aip.amendment}`,
      problems: aip.problems,
    }
  }
}
