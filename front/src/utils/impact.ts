import type {
  AreaFixa,
  AreaNotamCsv,
  AreaTemporaria,
  CruzamentoSemImpactoRota,
  FiltroImpacto,
  LatLon,
  RotaAnalisada
} from "../types"
import type { AreaMapaSelecionada } from "../app/types"
import { areaFixaKey, areaManualKey, areaNotamKey } from "../app/keys"
import { lineIntersectsCircle, lineIntersectsPolygon } from "./geometry"
import { hasCircleGeometry } from "./notam"

export function rotaCasaNoFiltro(rota: RotaAnalisada, filtro: FiltroImpacto): boolean {
  if (filtro === "TODAS") return true
  if (filtro === "IMPACTADAS") return !!rota.impactada
  if (filtro === "CRUZA") return rota.status === "CRUZA"
  if (filtro === "LIVRE") return rota.status === "LIVRE"
  if (filtro === "PERMANENTE") return !!rota.impactada_fixa
  if (filtro === "TEMPORARIA") return !!rota.impactada_temporaria
  if (filtro === "AMBAS") return !!rota.impactada_fixa && !!rota.impactada_temporaria
  return true
}

export function linhaCruzaNotam(linha: LatLon[], notam: AreaNotamCsv): boolean {
  if (hasCircleGeometry(notam)) {
    return lineIntersectsCircle(linha, notam.center, notam.radius_m)
  }

  return lineIntersectsPolygon(linha, notam.coords_latlon)
}

export function linhaCruzaAreaFixa(linha: LatLon[], area: AreaFixa): boolean {
  return area.coords_latlon.some((anel) => lineIntersectsPolygon(linha, anel))
}

export type AreasDoMapa = {
  fixas: AreaFixa[]
  notams: AreaNotamCsv[]
  manuais: AreaTemporaria[]
}

export function rotasAfetadasPorArea(
  area: NonNullable<AreaMapaSelecionada>,
  areas: AreasDoMapa,
  rotas: RotaAnalisada[]
): RotaAnalisada[] {
  if (area.tipo === "NOTAM") {
    return rotas.filter((rota) => rota.impactos_temporarias.some((notam) => areaNotamKey(notam) === area.chave))
  }

  if (area.tipo === "FIXA") {
    return rotas.filter((rota) => rota.impactos_fixas.some((fixa) => areaFixaKey(fixa) === area.chave))
  }

  const encontrada = areas.manuais.find((item) => areaManualKey(item) === area.chave)
  if (!encontrada) return []
  return rotas.filter((rota) => lineIntersectsPolygon(rota.coords_latlon, encontrada.coords_latlon))
}

export function rotasQueCruzamSemImpacto(
  area: NonNullable<AreaMapaSelecionada>,
  rotas: RotaAnalisada[]
): { rota: RotaAnalisada; cruzamento: CruzamentoSemImpactoRota }[] {
  if (area.tipo === "MANUAL") return []

  const result: { rota: RotaAnalisada; cruzamento: CruzamentoSemImpactoRota }[] = []
  for (const rota of rotas) {
    const cruzamento = rota.cruza_sem_impacto?.find((c) =>
      c.tipo === "NOTAM"
        ? area.tipo === "NOTAM" && areaNotamKey(c.area as AreaNotamCsv) === area.chave
        : area.tipo === "FIXA" && areaFixaKey(c.area as AreaFixa) === area.chave
    )
    if (cruzamento) result.push({ rota, cruzamento })
  }
  return result
}

export type AreaImpactada = {
  tipo: "FIXA" | "NOTAM" | "MANUAL"
  chave: string
  nome: string
  detalhe: string
}

export function areasCruzadasPelaLinha(linha: LatLon[], areas: AreasDoMapa): AreaImpactada[] {
  if (linha.length < 2) return []

  const result: AreaImpactada[] = []

  for (const area of areas.fixas) {
    if (linhaCruzaAreaFixa(linha, area)) {
      result.push({
        tipo: "FIXA",
        chave: areaFixaKey(area),
        nome: area.nome,
        detalhe: area.area_type || area.fir_match || "-"
      })
    }
  }

  for (const area of areas.notams) {
    if (linhaCruzaNotam(linha, area)) {
      result.push({
        tipo: "NOTAM",
        chave: areaNotamKey(area),
        nome: area.nome,
        detalhe: area.numero_notam || area.fir_match || "-"
      })
    }
  }

  for (const area of areas.manuais) {
    if (area.ativa === false) continue
    if (lineIntersectsPolygon(linha, area.coords_latlon)) {
      result.push({
        tipo: "MANUAL",
        chave: areaManualKey(area),
        nome: area.nome,
        detalhe: "Área manual"
      })
    }
  }

  return result
}
