export type LatLon = [number, number]

export interface KmlAreaModel {
  nome: string
  descricao?: string
  coords_latlon: LatLon[]
}
