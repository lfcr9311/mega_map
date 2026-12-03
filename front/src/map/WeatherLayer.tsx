import { TileLayer } from "react-leaflet"
import { urlDaApi } from "../services/api"

export function WeatherLayer({ campo, horario, zoomMax }: { campo: string; horario: string; zoomMax: number }) {
  return (
    <TileLayer
      key={`${campo}|${horario}`}
      url={urlDaApi(`/api/weather/tile/${campo}/${encodeURIComponent(horario)}/{z}/{x}/{y}.png`)}
      attribution='Tempo &copy; <a href="https://www.tomorrow.io/">Tomorrow.io</a>'
      minNativeZoom={1}
      maxNativeZoom={zoomMax}
      opacity={0.6}
      zIndex={5}
      updateWhenIdle
      updateWhenZooming={false}
      keepBuffer={0}
    />
  )
}
