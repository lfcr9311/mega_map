import type { AreaNotamCsv, LatLon } from "../types"
import { areaNotamKey } from "../app/keys"
import { distanciaAoPonto, faixaDoVoo, type GeometriaArea } from "./impactEngine"
import { atividadeDoNotam } from "./notamSchedule"
import { hasCircleGeometry, limitesFt } from "./notam"
import { sobrepoe, type Intervalo } from "./time"

const ANTES_MIN = 30
const DEPOIS_MIN = 5 * 60
const NM = 1852

export type CriteriosDesvio = {
  decolagem: number | null
  nivelFt: number | null
  origem: LatLon | null
  destino: LatLon | null
}

function geometria(notam: AreaNotamCsv): GeometriaArea {
  return hasCircleGeometry(notam)
    ? { tipo: "circulo", centro: notam.center, raio_m: notam.radius_m }
    : { tipo: "poligono", aneis: [notam.coords_latlon] }
}

export function notamsParaDesvio(notams: AreaNotamCsv[], c: CriteriosDesvio): { ids: string[]; total: number } | null {
  if (c.decolagem === null && c.nivelFt === null) return null

  const janela: Intervalo | null =
    c.decolagem === null ? null : [c.decolagem - ANTES_MIN * 60_000, c.decolagem + DEPOIS_MIN * 60_000]

  const ids = new Set<string>()

  for (const notam of notams) {
    if (janela && !atividadeDoNotam(notam).some((ativa) => sobrepoe(ativa, janela))) continue

    if (c.nivelFt !== null) {
      const geo = geometria(notam)
      const distancias = [c.origem, c.destino].filter(Boolean).map((p) => distanciaAoPonto(geo, p as LatLon) / NM)
      const perto = distancias.length ? Math.min(...distancias) : 0
      const [baixo, alto] = faixaDoVoo(c.nivelFt, perto)
      const [inferior, superior] = limitesFt(notam.f, notam.g)
      if (baixo > superior || alto < inferior) continue
    }

    ids.add(notam.numero_notam || areaNotamKey(notam))
  }

  return { ids: [...ids], total: notams.length }
}

export type TipoArea = "NOTAM" | "MANUAL"

export type DesvioAreas = "AMBAS" | "MANUAL" | "NOTAM" | "NENHUM"

export const DESVIAR_DE: Record<DesvioAreas, TipoArea[]> = {
  AMBAS: ["NOTAM", "MANUAL"],
  MANUAL: ["MANUAL"],
  NOTAM: ["NOTAM"],
  NENHUM: []
}

export const OPCOES_DESVIO: { valor: DesvioAreas; rotulo: string }[] = [
  { valor: "AMBAS", rotulo: "Áreas manuais e NOTAM" },
  { valor: "MANUAL", rotulo: "Só áreas manuais" },
  { valor: "NOTAM", rotulo: "Só NOTAM" },
  { valor: "NENHUM", rotulo: "Não desviar" }
]
