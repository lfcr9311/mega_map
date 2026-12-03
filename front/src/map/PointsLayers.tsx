import { useMemo } from "react"
import { CircleMarker, Popup, Tooltip } from "react-leaflet"
import type { Navaid, NavaidType, Waypoint } from "../services/api"
import type { Airport } from "../types"
import {
  COR_AEROPORTO,
  COR_DVOR,
  COR_DVOR_DME,
  COR_NDB,
  COR_VOR,
  COR_VOR_DME,
  COR_WAYPOINT
} from "./colors"
import { STACK } from "./layers"
import { StackedGroup } from "./StackedGroup"

function corNavaid(type: NavaidType): string {
  if (type === "DVOR") return COR_DVOR
  if (type === "VOR_DME") return COR_VOR_DME
  if (type === "DVOR_DME") return COR_DVOR_DME
  if (type === "NDB") return COR_NDB
  return COR_VOR
}

function estiloPonto(cor: string) {
  return { color: cor, fillColor: cor, fillOpacity: 0.9, weight: 1 }
}

export function AirportsLayer({ aeroportos }: { aeroportos: Airport[] }) {
  return (
    <StackedGroup order={STACK.pontos}>
      {aeroportos.map((aeroporto) => (
        <CircleMarker
          key={aeroporto.icao}
          center={[aeroporto.latitude, aeroporto.longitude]}
          radius={2}
          pathOptions={estiloPonto(COR_AEROPORTO)}
        >
          <Tooltip sticky>{aeroporto.icao}</Tooltip>
        </CircleMarker>
      ))}
    </StackedGroup>
  )
}

export function WaypointsLayer({ waypoints }: { waypoints: Waypoint[] }) {
  return (
    <StackedGroup order={STACK.pontos}>
      {waypoints.map((waypoint) => (
        <CircleMarker
          key={waypoint.ident}
          center={[waypoint.latitude, waypoint.longitude]}
          radius={2}
          pathOptions={estiloPonto(COR_WAYPOINT)}
        >
          <Tooltip sticky>{waypoint.ident}</Tooltip>
        </CircleMarker>
      ))}
    </StackedGroup>
  )
}

export function isNdb(navaid: Navaid) {
  return navaid.type === "NDB"
}

export function NavaidsLayer({ navaids }: { navaids: Navaid[] }) {
  const validos = useMemo(() => {
    return navaids
      .map((navaid) => ({
        ...navaid,
        ident: String(navaid.ident ?? "").trim().toUpperCase(),
        latitude: Number(navaid.latitude),
        longitude: Number(navaid.longitude)
      }))
      .filter((navaid) =>
        navaid.ident &&
        Math.abs(navaid.latitude) <= 90 &&
        Math.abs(navaid.longitude) <= 180
      )
  }, [navaids])

  return (
    <StackedGroup order={STACK.pontos}>
      {validos.map((navaid, index) => (
        <CircleMarker
          key={`${navaid.type}-${navaid.ident}-${index}`}
          center={[navaid.latitude, navaid.longitude]}
          radius={3}
          pathOptions={estiloPonto(corNavaid(navaid.type))}
        >
          <Tooltip sticky>{navaid.ident} | {navaid.type}</Tooltip>
          <Popup>
            <div>
              <div><strong>Ident:</strong> {navaid.ident}</div>
              <div><strong>Tipo:</strong> {navaid.type}</div>
              {navaid.name ? <div><strong>Nome:</strong> {navaid.name}</div> : null}
              {navaid.frequency ? <div><strong>Frequência:</strong> {navaid.frequency}</div> : null}
              <div><strong>Latitude:</strong> {navaid.latitude}</div>
              <div><strong>Longitude:</strong> {navaid.longitude}</div>
            </div>
          </Popup>
        </CircleMarker>
      ))}
    </StackedGroup>
  )
}
