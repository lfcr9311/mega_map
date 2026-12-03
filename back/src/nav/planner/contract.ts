import type { AirwayLevel } from '../graph/nav-graph'
import type { LatLon } from '../geo'

export interface AltitudeOut {
  ft: number
  desc: string
}

export interface PointOut {
  id: number | null
  ident: string
  lat: number
  lon: number
  kind: string
  altitude: AltitudeOut | null
}

export interface PointRef {
  id?: number | null
  ident?: string | null
  lat?: number | null
  lon?: number | null
}

export interface RouteLegOut {
  airway: string
  km: number
}

export interface ProcedureOut {
  key: string
  name: string
  transition: string
  label: string
  runway_transitions: string[]
}

export interface ChosenProcedureOut extends ProcedureOut {
  chain: PointOut[]
}

export interface RouteIn {
  origin: string
  destination: string
  runway_dep?: string | null
  runway_arr?: string | null
  sid?: string | null
  star?: string | null
  avoid_notams?: boolean
  avoid_kinds?: ('NOTAM' | 'MANUAL')[]
  avoid_firs?: string[]
  avoid_notam_ids?: string[]
  level?: AirwayLevel | null
  edited?: { path: PointRef[]; fallback: [number, number] } | null
  via?: { lat: number; lon: number }[]
}

export interface RouteOut {
  points: PointOut[]
  legs: RouteLegOut[]
  km: number
  direct_km: number
  sid: ChosenProcedureOut | null
  star: ChosenProcedureOut | null
  avoidance_applied: boolean
  warnings: string[]
  avoid_zones?: { id: string; polygon: LatLon[] }[]
  via_points: PointOut[]
}

export interface AnnotateOut {
  points: PointOut[]
  legs: RouteLegOut[]
  km: number
}

export interface ZoneIn {
  id: string
  polygon: LatLon[]
}
