export type LatLon = [number, number]

export type AreaType = "RESTRICTED" | "PROHIBITED" | "DANGER" | string
export type TipoImpacto = "NENHUM" | "PERMANENTE" | "TEMPORARIA" | "AMBAS"
export type FiltroImpacto =
  | "TODAS"
  | "IMPACTADAS"
  | "PERMANENTE"
  | "TEMPORARIA"
  | "AMBAS"
  | "CRUZA"
  | "LIVRE"

export type StatusRota = "IMPACTADA" | "CRUZA" | "LIVRE"

export type MotivoSemImpacto = "altitude" | "validade" | "horario" | "permanente"

export interface Airport {
  icao: string
  latitude: number
  longitude: number
}

export interface Waypoint {
  ident: string
  latitude: number
  longitude: number
}

export interface AreaFixa {
  nome: string
  area_type: string
  fir_match: string
  coords_latlon: LatLon[][]
  f?: string
  g?: string
  tipo_eac?: "D" | "P" | "R"
}

export interface AreaNotamCsv {
  nome: string
  numero_notam: string
  fir_match: string
  area_type: string
  valid_from: string
  valid_to: string
  q_line: string
  coords_latlon: [number, number][]
  texto_notam: string
  f: string
  g: string
  source_id: string
  d?: string
  geometry_type?: "POLYGON" | "CIRCLE"
  center?: [number, number] | null
  radius_m?: number | null
  lido?: boolean
  duplicatas?: string[]
  area_aip?: string | null
  historico?: boolean
  visto_ate?: string
  fonte?: "AISWEB" | "FAA"
}

export interface AreaOperacional {
  id: string
  nome: string
  coords_latlon: LatLon[]
  observacao: string | null
  criada_em: string
}

export interface AreaTemporaria {
  id?: string
  nome: string
  coords_latlon: LatLon[]
  origem?: "MANUAL" | "KML"
  ativa?: boolean
}

export interface AeroviaLinha {
  nome: string
  coords_latlon: LatLon[]
}

export interface ImpactoAerovia {
  aerovia_nome: string
  area_nome: string
  area_tipo: string
}

export interface RotaEstimado {
  ident: string
  latitude: number
  longitude: number
  distancia_acumulada_nm: number
  tempo_acumulado_min: number
  estimado: string
}

export interface RotaPeriodo {
  inicio: string | null
  fim: string | null
  dias: number[]
}

export interface RotaAnalisada {
  ident: string
  tipo_anv: string
  nivel_voo: string
  origem: string
  destino: string
  eobt: string
  eet: string
  eta: string
  rota_texto: string
  linha_original: string
  coords_latlon: LatLon[]
  estimados?: RotaEstimado[]
  periodo?: RotaPeriodo | null
  nivel_ft?: number | null
  duracao_min?: number
  impactos_temporarias: AreaNotamCsv[]
  impactos_fixas: AreaFixa[]
  impactada: boolean
  impactada_fixa: boolean
  impactada_temporaria: boolean
  tipo_impacto: TipoImpacto
  status?: StatusRota
  cruza_sem_impacto?: CruzamentoSemImpactoRota[]
}

export interface CruzamentoSemImpactoRota {
  tipo: "NOTAM" | "FIXA"
  area: AreaNotamCsv | AreaFixa
  motivos: MotivoSemImpacto[]
  faixa: [number, number]
}

export interface BootstrapResponse {
  aeroportos: Airport[]
  waypoints: Waypoint[]
  areas_fixas: AreaFixa[]
  areas_notam_csv: AreaNotamCsv[]
  areas_temporarias: AreaTemporaria[]
  rotas_analisadas: RotaAnalisada[]
  aerovias_alta: AeroviaLinha[]
  aerovias_baixa: AeroviaLinha[]
  aerovias_uruguay: AeroviaLinha[]
  impactos_aerovias: ImpactoAerovia[]
}