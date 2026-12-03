export type LatLon = [number, number]

export type ManualRouteRequestModel = {
  origem: string
  destino: string
  rota: string
  horario_decolagem?: string
  velocidade_media_kt?: number
  source?: string
  desviar?: boolean
  desviar_de?: ('NOTAM' | 'MANUAL')[]
  avoid_notam_ids?: string[]
  pista_saida?: string | null
  pista_chegada?: string | null
  sid?: string | null
  star?: string | null
}

export type ManualRoutePointModel = {
  ident: string
  latitude: number
  longitude: number
  type: 'AIRPORT' | 'WAYPOINT'
}

export type ManualRouteSegmentModel = {
  type: 'DCT' | 'AIRWAY' | 'SID' | 'STAR'
  from: string
  to: string
  airway?: string
  coords_latlon: LatLon[]
}

export type ManualRouteResponseModel = {
  origem: string
  destino: string
  rota: string
  coords_latlon: LatLon[]
  pontos_resolvidos: string[]
  segmentos: ManualRouteSegmentModel[]
  distancia_total_nm: number
  estimativas?: ManualRouteEstimateModel[]
  desvio?: ManualRouteDetourModel
  procedimentos?: ManualRouteProceduresModel
}

export type ManualRouteProcedureModel = {
  nome: string
  transicao: string
  pista: string | null
  pontos: string[]
}

export type ManualRouteProceduresModel = {
  sid: ManualRouteProcedureModel | null
  star: ManualRouteProcedureModel | null
  avisos: string[]
}

export type ManualRouteDetourModel = {
  trechos: { de: string; para: string; rota: string; areas: string[] }[]
  avisos: string[]
  coords_originais: LatLon[]
  distancia_original_nm: number
}

export type ManualRouteEstimateModel = {
  ident: string
  latitude: number
  longitude: number
  distancia_acumulada_nm: number
  tempo_decorrido_min: number
  horario_zulu: string
  dias_adicionais: number
}

export type ManualRouteAirportModel = {
  ident: string
  latitude: number
  longitude: number
}

export type ManualRouteWaypointModel = {
  ident: string
  latitude: number
  longitude: number
}

export type ManualRouteAirwayModel = {
  nome: string
  coords_latlon: LatLon[]
}

export type GeoJsonFeatureCollectionModel = {
  type: string
  features: GeoJsonFeatureModel[]
}

export type GeoJsonFeatureModel = {
  type: string
  properties?: Record<string, unknown>
  geometry?: GeoJsonGeometryModel | null
}

export type GeoJsonGeometryModel =
  | {
      type: 'LineString'
      coordinates: number[][]
    }
  | {
      type: 'MultiLineString'
      coordinates: number[][][]
    }
