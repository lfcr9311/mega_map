import type { GraphMeta } from '../graph/nav-graph'
import type { Segment } from '../build/eaip'

export type Direction = '' | '>' | '<'

export interface NavAirport {
  icao: string
  lat: number
  lon: number
}

export interface NavRunway {
  ident: string
  bearing: number
  length_ft: number
  elevation_ft: number
}

export interface NavAirwayLeg {
  airway: string
  from: string
  from_lat: number
  from_lon: number
  to: string
  to_lat: number
  to_lon: number
  km: number
  direction?: Direction
}

export interface NavProcedurePoint {
  ident: string
  lat: number
  lon: number
  path_term: string
  altitude_ft: number
  alt_desc: string
}

export interface NavProcedure {
  name: string
  transition: string
  points: NavProcedurePoint[]
}

export interface NavData {
  airports: NavAirport[]
  runways: Record<string, NavRunway[]>
  airways: NavAirwayLeg[]
  sids: Record<string, NavProcedure[]>
  stars: Record<string, NavProcedure[]>
  approaches: Record<string, NavProcedure[]>
}

export interface NavBuildOptions {
  cycle?: string
  zip?: string
  dataDir: string
  useAip: boolean
  log: (message: string) => void
}

export interface NavBuildResult {
  data: NavData
  cycle: string | null
  segments?: Segment[]
  directions?: GraphMeta['directions']
  directionsLabel?: string
  problems?: string[]
}

export interface NavSource {
  readonly id: string
  readonly label: string
  readonly description: string
  build(options: NavBuildOptions): Promise<NavBuildResult>
}
