import { useMemo } from "react"
import { FeatureGroup, Pane, Polygon, Popup, Tooltip } from "react-leaflet"
import L from "leaflet"
import type { FirArea, WorldFir } from "../services/api"
import { COR_FIR, COR_FIR_MUNDO } from "./colors"
import { STACK } from "./layers"
import { StackedGroup } from "./StackedGroup"

const PANE_FIRS_MUNDO = "firs-mundo"
const ATRIBUICAO_FIRS_MUNDO =
  'FIRs: <a href="https://github.com/vatsimnetwork/vatspy-data-project">VATSpy</a> (CC BY-SA 4.0)'

export function WorldFirsLayer({ firs }: { firs: WorldFir[] }) {
  const renderer = useMemo(() => L.canvas({ pane: PANE_FIRS_MUNDO }), [])

  return (
    <Pane name={PANE_FIRS_MUNDO} style={{ zIndex: 350 }}>
      <FeatureGroup>
        {firs.map((fir) => (
          <Polygon
            key={fir.id}
            positions={fir.poligonos}
            renderer={renderer}
            attribution={ATRIBUICAO_FIRS_MUNDO}
            pathOptions={{
              color: COR_FIR_MUNDO,
              weight: 1,
              opacity: 0.6,
              fillColor: COR_FIR_MUNDO,
              fillOpacity: 0.02
            }}
          >
            <Tooltip sticky>{fir.id} - {fir.nome}</Tooltip>
            <Popup>
              <div>
                <div><strong>Nome:</strong> {fir.nome || "-"}</div>
                <div><strong>ICAO:</strong> {fir.id}</div>
                <div><strong>País:</strong> {fir.pais || "-"}</div>
                <div><strong>Fonte:</strong> VATSpy, não oficial</div>
              </div>
            </Popup>
          </Polygon>
        ))}
      </FeatureGroup>
    </Pane>
  )
}

export function BrazilFirsLayer({ firs }: { firs: FirArea[] }) {
  return (
    <StackedGroup order={STACK.firs}>
      {firs.map((fir) => (
        <Polygon
          key={fir.id || fir.icaocode || fir.ident || fir.nome}
          positions={fir.coords_latlon}
          pathOptions={{
            color: COR_FIR,
            weight: 1,
            opacity: 0.18,
            fillColor: COR_FIR,
            fillOpacity: 0.015
          }}
        >
          <Tooltip sticky>{fir.nome || fir.ident || fir.icaocode}</Tooltip>
          <Popup>
            <div>
              <div><strong>Nome:</strong> {fir.nome || "-"}</div>
              <div><strong>Ident:</strong> {fir.ident || "-"}</div>
              <div><strong>ICAO:</strong> {fir.icaocode || "-"}</div>
              <div><strong>FIR relacionada:</strong> {fir.relatedfir || "-"}</div>
              <div><strong>Tipo:</strong> {fir.tipo || "-"}</div>
              <div><strong>Fonte:</strong> {fir.fonte === "VATSpy" ? "VATSpy, não oficial (DECEA indisponível)" : "DECEA"}</div>
            </div>
          </Popup>
        </Polygon>
      ))}
    </StackedGroup>
  )
}
