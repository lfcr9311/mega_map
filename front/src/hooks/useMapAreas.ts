import { useMemo } from "react"
import type { AreaFixa, AreaNotamCsv, AreaTemporaria } from "../types"
import type { AreasDoMapa } from "../utils/impact"
import { hasCircleGeometry } from "../utils/notam"
import { normalizeRing } from "../utils/normalizers"

export function useMapAreas(
  fixas: AreaFixa[],
  notams: AreaNotamCsv[],
  manuais: AreaTemporaria[]
): AreasDoMapa {
  const fixasValidas = useMemo(() => {
    return fixas
      .map((area) => ({
        ...area,
        coords_latlon: (Array.isArray(area.coords_latlon) ? area.coords_latlon : [])
          .map((anel) => normalizeRing(anel))
          .filter((anel) => anel.length >= 3)
      }))
      .filter((area) => area.coords_latlon.length > 0)
  }, [fixas])

  const notamsValidos = useMemo(() => {
    return notams
      .map((area) => (hasCircleGeometry(area) ? area : { ...area, coords_latlon: normalizeRing(area.coords_latlon) }))
      .filter((area) => hasCircleGeometry(area) || area.coords_latlon.length >= 3)
  }, [notams])

  const manuaisValidas = useMemo(() => {
    return manuais
      .map((area) => ({ ...area, coords_latlon: normalizeRing(area.coords_latlon) }))
      .filter((area) => area.coords_latlon.length >= 3)
  }, [manuais])

  return useMemo(
    () => ({ fixas: fixasValidas, notams: notamsValidos, manuais: manuaisValidas }),
    [fixasValidas, notamsValidos, manuaisValidas]
  )
}
