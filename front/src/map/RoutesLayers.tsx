import { Fragment } from "react"
import { Marker, Polyline, Popup, Tooltip } from "react-leaflet"
import L from "leaflet"
import { formatarDuracaoMin, type ManualRouteResponse } from "../services/api"
import type { RotaAnalisada } from "../types"
import type { AreaImpactada } from "../utils/impact"
import { rotaKey } from "../app/keys"
import { formatHhmm } from "../utils/format"
import {
  COR_ROTA_BASE,
  COR_ROTA_CRUZA,
  COR_ROTA_IMPACTADA,
  COR_ROTA_MANUAL,
  COR_ROTA_ORIGINAL,
  COR_ROTA_SELECIONADA
} from "./colors"
import { estimatedPointLabelIcon } from "./estimatedLabel"
import { STACK } from "./layers"
import { StackedGroup } from "./StackedGroup"

export function RplRoutesLayer(props: {
  rotas: RotaAnalisada[]
  rotaSelecionadaKey: string | null
  chavesAfetadasPelaArea: Set<string> | null
  chavesCruzamArea: Set<string> | null
  onSelecionarRota: (rota: RotaAnalisada | null) => void
}) {
  const { rotaSelecionadaKey, chavesAfetadasPelaArea, chavesCruzamArea } = props

  return (
    <StackedGroup order={STACK.rotas}>
      {props.rotas.map((rota) => {
        const key = rotaKey(rota)
        const selecionada = rotaSelecionadaKey === key
        const afetadaPelaArea = chavesAfetadasPelaArea?.has(key) ?? false

        const cruza = rota.status === "CRUZA"
        let color = rota.impactada ? COR_ROTA_IMPACTADA : cruza ? COR_ROTA_CRUZA : COR_ROTA_BASE
        let weight = 2
        let opacity = rota.impactada || cruza ? 0.9 : 0.75
        let dashArray: string | undefined = cruza ? "6 5" : undefined

        if (selecionada) {
          color = COR_ROTA_SELECIONADA
          weight = 5
          opacity = 1
          dashArray = undefined
        } else if (rotaSelecionadaKey) {
          opacity = 0.12
        } else if (chavesAfetadasPelaArea) {
          const cruzaArea = chavesCruzamArea?.has(key) ?? false
          color = afetadaPelaArea ? COR_ROTA_IMPACTADA : cruzaArea ? COR_ROTA_CRUZA : COR_ROTA_BASE
          weight = afetadaPelaArea ? 3 : 2
          opacity = afetadaPelaArea || cruzaArea ? 0.95 : 0.12
          dashArray = cruzaArea && !afetadaPelaArea ? "6 5" : undefined
        }

        return (
          <Fragment key={key}>
            <Polyline
              positions={rota.coords_latlon}
              pathOptions={{ color, weight, opacity, dashArray }}
              eventHandlers={{
                click: (e) => {
                  L.DomEvent.stopPropagation(e)
                  props.onSelecionarRota(selecionada ? null : rota)
                }
              }}
            >
              <Tooltip sticky>
                {rota.ident || `${rota.origem}-${rota.destino}`} | {formatHhmm(rota.eobt)}
              </Tooltip>
            </Polyline>

            {selecionada && rota.estimados?.map((point, index) => (
              <Marker
                key={`${point.ident}-${index}`}
                position={[point.latitude, point.longitude]}
                icon={estimatedPointLabelIcon(point.ident || `P${index + 1}`, formatHhmm(point.estimado))}
                interactive={false}
              />
            ))}
          </Fragment>
        )
      })}
    </StackedGroup>
  )
}

export function ManualRouteLayer(props: { rota: ManualRouteResponse; areasCruzadas: AreaImpactada[] }) {
  const { rota, areasCruzadas } = props

  return (
    <StackedGroup order={STACK.rotaManual}>
      {rota.desvio?.trechos.length ? (
        <Polyline
          positions={rota.desvio.coords_originais}
          pathOptions={{ color: COR_ROTA_ORIGINAL, weight: 2, opacity: 0.8, dashArray: "4 6" }}
          interactive={false}
        />
      ) : null}
      <Polyline
        positions={rota.coords_latlon}
        pathOptions={{
          color: areasCruzadas.length > 0 ? COR_ROTA_IMPACTADA : COR_ROTA_MANUAL,
          weight: 4,
          opacity: 1
        }}
      >
        <Popup>
          <div>
            <div><strong>Origem:</strong> {rota.origem}</div>
            <div><strong>Destino:</strong> {rota.destino}</div>
            <div><strong>Rota:</strong> {rota.rota}</div>
            <div><strong>Distância:</strong> {rota.distancia_total_nm} NM</div>
            <div><strong>Pontos:</strong> {rota.pontos_resolvidos.join(" → ")}</div>
            <div><strong>Áreas cruzadas:</strong> {areasCruzadas.length}</div>
          </div>
        </Popup>

        <Tooltip sticky>
          {rota.origem} → {rota.destino}
          {areasCruzadas.length > 0 ? ` | cruza ${areasCruzadas.length} área(s)` : ""}
        </Tooltip>
      </Polyline>

      {rota.estimativas?.map((point, index) => {
        const ident = point.ident || `P${index + 1}`
        const estimado = formatHhmm(point.horario_zulu)

        return (
          <Marker
            key={`${ident}-${index}`}
            position={[point.latitude, point.longitude]}
            icon={estimatedPointLabelIcon(ident, estimado)}
          >
            <Popup>
              <div>
                <div><strong>{ident}</strong></div>
                <div>
                  Horário estimado: <strong>{estimado}Z</strong>
                  {point.dias_adicionais > 0 ? ` (+${point.dias_adicionais}d)` : ""}
                </div>
                <div>Voo decorrido: <strong>{formatarDuracaoMin(point.tempo_decorrido_min)}</strong></div>
                <div>Distância acumulada: <strong>{point.distancia_acumulada_nm} NM</strong></div>
              </div>
            </Popup>
          </Marker>
        )
      })}
    </StackedGroup>
  )
}
