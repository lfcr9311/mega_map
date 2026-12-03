import type { AreaFixa, AreaNotamCsv, AreaTemporaria, RotaAnalisada } from "../types"

export function rotaKey(rota: RotaAnalisada) {
  return `${rota.ident}|${rota.origem}|${rota.destino}|${rota.eobt}|${rota.tipo_anv}|${rota.linha_original}`
}

export function areaNotamKey(area: AreaNotamCsv) {
  return `NOTAM|${area.numero_notam || area.nome}|${area.fir_match}|${area.geometry_type}|${area.source_id || ""}`
}

export function areaFixaKey(area: AreaFixa) {
  return `FIXA|${area.nome}|${area.area_type}|${area.fir_match}`
}

export function areaManualKey(area: AreaTemporaria) {
  return `MANUAL|${area.nome}`
}
