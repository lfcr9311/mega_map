import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { CircleMarker, Polygon, Polyline, Tooltip, useMap, useMapEvents } from "react-leaflet"
import L from "leaflet"
import { legKey, type Planner } from "../hooks/usePlanner"
import { plannerApi, type AirwayLevel, type Network, type RoutePoint } from "../services/plannerApi"

const NETWORK_MIN_ZOOM = 5
const FIXES_MIN_ZOOM = 7
const PAD_DEG = 0.6
const DEBOUNCE_MS = 150

const COR_MALHA = "#475569"
const COR_ROTA = "#22d3ee"
const COR_SID = "#4ade80"
const COR_STAR = "#f472b6"
const COR_DESVIO = "#fb923c"

const latLng = (p: RoutePoint): [number, number] => [p.lat, p.lon]

function NetworkOverlay(props: { source: string | null; level: AirwayLevel | null; showFixes: boolean }) {
  const map = useMap()
  const [network, setNetwork] = useState<Network | null>(null)
  const abort = useRef<AbortController | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const load = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(async () => {
      abort.current?.abort()
      const zoom = map.getZoom()
      if (zoom < NETWORK_MIN_ZOOM) {
        setNetwork(null)
        return
      }
      const ctrl = new AbortController()
      abort.current = ctrl
      const b = map.getBounds()
      try {
        const net = await plannerApi.network(
          props.source,
          {
            south: b.getSouth() - PAD_DEG,
            west: b.getWest() - PAD_DEG,
            north: b.getNorth() + PAD_DEG,
            east: b.getEast() + PAD_DEG
          },
          props.showFixes && zoom >= FIXES_MIN_ZOOM,
          props.level,
          ctrl.signal
        )
        if (!ctrl.signal.aborted) setNetwork(net)
      } catch {
      }
    }, DEBOUNCE_MS)
  }, [map, props.source, props.level, props.showFixes])

  useMapEvents({ moveend: load })

  useEffect(() => {
    load()
    return () => {
      clearTimeout(timer.current)
      abort.current?.abort()
    }
  }, [load])

  const edges = useMemo(
    () => (network?.edges ?? []).map(([la1, lo1, la2, lo2]): [number, number][] => [[la1, lo1], [la2, lo2]]),
    [network]
  )

  if (!network) return null

  return (
    <>
      <Polyline positions={edges} pathOptions={{ color: COR_MALHA, weight: 1, opacity: 0.7 }} interactive={false} />
      {network.fixes.map(([ident, lat, lon]) => (
        <CircleMarker
          key={`${ident}-${lat}-${lon}`}
          center={[lat, lon]}
          radius={1.6}
          pathOptions={{ color: "#94a3b8", weight: 1 }}
          interactive={false}
        >
          <Tooltip permanent direction="right" offset={[4, 0]} className="planner-label planner-label-dim">{ident}</Tooltip>
        </CircleMarker>
      ))}
    </>
  )
}

type Props = {
  planner: Planner
  source: string | null
  level: AirwayLevel | null
  showNetwork: boolean
  showFixes: boolean
}

export function PlannerLayer({ planner, source, level, showNetwork, showFixes }: Props) {
  const map = useMap()
  const { route, fitToken, hoveredLeg } = planner
  const fitted = useRef(0)

  useEffect(() => {
    if (!route?.points.length || fitToken === fitted.current) return
    fitted.current = fitToken
    map.fitBounds(L.latLngBounds(route.points.map(latLng)).pad(0.15), { animate: false })
  }, [map, route, fitToken])

  return (
    <>
      {showNetwork ? <NetworkOverlay source={source} level={level} showFixes={showFixes} /> : null}

      {route?.avoidZones.map((zone) => (
        <Polygon
          key={`evitado-${zone.id}`}
          positions={zone.polygon}
          pathOptions={{ color: COR_DESVIO, weight: 2, dashArray: "6 5", fillColor: COR_DESVIO, fillOpacity: 0.08 }}
        >
          <Tooltip sticky>NOTAM {zone.id} · evitado pelo planejador</Tooltip>
        </Polygon>
      ))}

      {route?.legs.map((_, k) => {
        const a = route.points[k]
        const b = route.points[k + 1]
        const dct = route.dct.has(legKey(a, b))
        const hovered = hoveredLeg === k
        return (
          <Polyline
            key={`leg-${k}-${a.ident}-${b.ident}-${dct}-${hovered}`}
            positions={[latLng(a), latLng(b)]}
            pathOptions={{ color: hovered ? "#ffffff" : COR_ROTA, weight: hovered ? 5 : 3, dashArray: dct ? "6 6" : undefined }}
            eventHandlers={{
              mouseover: () => planner.setHoveredLeg(k),
              mouseout: () => planner.setHoveredLeg(null)
            }}
          />
        )
      })}

      {route?.sidChain.length ? (
        <Polyline positions={route.sidChain.map(latLng)} pathOptions={{ color: COR_SID, weight: 3 }} interactive={false} />
      ) : null}
      {route?.starChain.length ? (
        <Polyline positions={route.starChain.map(latLng)} pathOptions={{ color: COR_STAR, weight: 3 }} interactive={false} />
      ) : null}

      {route?.points.map((p, k) => {
        const end = k === 0 || k === route.points.length - 1
        const virtual = p.kind === "V"
        const color = virtual ? COR_DESVIO : end ? "#ffffff" : COR_ROTA
        return (
          <CircleMarker
            key={`pt-${k}-${p.ident}`}
            center={latLng(p)}
            radius={end ? 5 : virtual ? 4 : 2.5}
            pathOptions={{ color, fillColor: color, fillOpacity: 1, weight: 1 }}
          >
            <Tooltip permanent direction="right" offset={[6, -6]} className={`planner-label ${virtual ? "planner-label-virtual" : ""}`}>
              {p.ident}
            </Tooltip>
          </CircleMarker>
        )
      })}
    </>
  )
}
