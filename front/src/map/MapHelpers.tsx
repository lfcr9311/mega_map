import { useEffect } from "react"
import { useMap, useMapEvents } from "react-leaflet"
import L from "leaflet"
import type { AreaFixa, AreaNotamCsv, AreaTemporaria, LatLon } from "../types"
import { hasCircleGeometry } from "../utils/notam"
import { normalizeRing } from "../utils/normalizers"

function boundsDaArea(
  areaNotam?: AreaNotamCsv | null,
  areaManual?: AreaTemporaria | null,
  areaFixa?: AreaFixa | null
): L.LatLngBounds | null {
  if (areaNotam) {
    if (hasCircleGeometry(areaNotam)) {
      return L.latLng(areaNotam.center[0], areaNotam.center[1]).toBounds(areaNotam.radius_m * 2)
    }

    const coords = normalizeRing(areaNotam.coords_latlon)
    if (coords.length >= 3) return L.latLngBounds(coords)
  }

  if (areaManual) {
    const coords = normalizeRing(areaManual.coords_latlon)
    if (coords.length >= 3) return L.latLngBounds(coords)
  }

  if (areaFixa) {
    const pontos: LatLon[] = areaFixa.coords_latlon.flatMap((anel) => normalizeRing(anel))
    if (pontos.length >= 3) return L.latLngBounds(pontos)
  }

  return null
}

export function FitToSelection(props: {
  areaManual?: AreaTemporaria | null
  areaNotam?: AreaNotamCsv | null
  areaFixa?: AreaFixa | null
  rota?: LatLon[] | null
}) {
  const map = useMap()
  const { areaManual, areaNotam, areaFixa, rota } = props

  useEffect(() => {
    const bounds =
      rota && rota.length >= 2 ? L.latLngBounds(rota) : boundsDaArea(areaNotam, areaManual, areaFixa)
    if (!bounds) return

    const timer = window.setTimeout(() => {
      if (!map.getBounds().contains(bounds)) map.fitBounds(bounds, { padding: [40, 40] })
    }, 80)

    return () => window.clearTimeout(timer)
  }, [map, areaManual, areaNotam, areaFixa, rota])

  return null
}

export function ResizeAwareMap() {
  const map = useMap()

  useEffect(() => {
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ animate: false })
    })

    observer.observe(map.getContainer())

    return () => observer.disconnect()
  }, [map])

  return null
}

export function MapClickHandler({ onClear }: { onClear: () => void }) {
  useMapEvents({
    click() {
      onClear()
    }
  })

  return null
}
