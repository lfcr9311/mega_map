import { Circle, Polygon, Popup, Tooltip } from "react-leaflet"
import L from "leaflet"
import type { AreaFixa, AreaNotamCsv, AreaOperacional, AreaTemporaria } from "../types"
import type { AreaSelecionadaNaoNula, AreaMapaSelecionada } from "../app/types"
import { areaFixaKey, areaManualKey, areaNotamKey } from "../app/keys"
import { hasCircleGeometry, isUpperLimitHigh } from "../utils/notam"
import {
  COR_AREA_DANGER,
  COR_AREA_DEFAULT,
  COR_AREA_DESTACADA,
  COR_AREA_MANUAL,
  COR_AREA_MANUAL_SELECIONADA,
  COR_AREA_OPERACIONAL,
  COR_AREA_PROHIBITED,
  COR_AREA_RESTRICTED,
  COR_NOTAM,
  COR_NOTAM_ALTO,
  COR_NOTAM_LIDO
} from "./colors"
import { STACK } from "./layers"
import { StackedGroup } from "./StackedGroup"

type CommonProps = {
  selecionada: AreaMapaSelecionada
  destacadas: Set<string>
  onSelecionar: (area: AreaSelecionadaNaoNula) => void
}

function estiloArea(cor: string, destacada: boolean) {
  return {
    color: destacada ? COR_AREA_DESTACADA : cor,
    weight: destacada ? 3 : 1.5,
    opacity: destacada ? 1 : 0.85,
    fillColor: destacada ? COR_AREA_DESTACADA : cor,
    fillOpacity: destacada ? 0.24 : 0.12
  }
}

function aoClicar(onSelecionar: CommonProps["onSelecionar"], area: AreaSelecionadaNaoNula) {
  return {
    click: (e: L.LeafletMouseEvent) => {
      L.DomEvent.stopPropagation(e)
      onSelecionar(area)
    }
  }
}

function corAreaFixa(area: AreaFixa): string {
  if (area.tipo_eac === "D") return COR_AREA_DANGER
  if (area.tipo_eac === "P") return COR_AREA_PROHIBITED
  if (area.tipo_eac === "R") return COR_AREA_RESTRICTED

  const t = area.area_type.trim().toUpperCase()
  if (t === "RESTRICTED") return COR_AREA_RESTRICTED
  if (t === "PROHIBITED") return COR_AREA_PROHIBITED
  if (t === "DANGER") return COR_AREA_DANGER
  return COR_AREA_DEFAULT
}

export function FixedAreasLayer(props: CommonProps & { areas: AreaFixa[] }) {
  return (
    <StackedGroup order={STACK.areasFixas}>
      {props.areas.flatMap((area, areaIndex) => {
        const chave = areaFixaKey(area)
        const cruzaRotaManual = props.destacadas.has(chave)
        const selecionada = props.selecionada?.tipo === "FIXA" && props.selecionada.chave === chave

        return area.coords_latlon.map((anel, anelIndex) => (
          <Polygon
            key={`${chave}-${areaIndex}-${anelIndex}`}
            positions={anel}
            pathOptions={estiloArea(corAreaFixa(area), selecionada || cruzaRotaManual)}
            eventHandlers={aoClicar(props.onSelecionar, { tipo: "FIXA", chave, nome: area.nome })}
          >
            <Popup>
              <div>
                <div><strong>Nome:</strong> {area.nome}</div>
                <div><strong>Tipo:</strong> {area.area_type || "-"}</div>
                <div><strong>Limites:</strong> {area.f || "?"} a {area.g || "?"}</div>
                {cruzaRotaManual && <div><strong>Cruza a rota manual</strong></div>}
              </div>
            </Popup>
            <Tooltip sticky>
              {area.nome}
              {cruzaRotaManual ? " | Cruza a rota manual" : ""}
            </Tooltip>
          </Polygon>
        ))
      })}
    </StackedGroup>
  )
}

function corNotam(area: AreaNotamCsv): string {
  if (area.lido) return COR_NOTAM_LIDO
  if (isUpperLimitHigh(area)) return COR_NOTAM_ALTO
  return COR_NOTAM
}

function NotamPopup({ area, cruzaRotaManual }: { area: AreaNotamCsv; cruzaRotaManual: boolean }) {
  return (
    <Popup>
      <div>
        <div><strong>Nome:</strong> {area.nome}</div>
        <div><strong>NOTAM:</strong> {area.numero_notam || "-"}</div>
        {area.duplicatas?.length ? <div><strong>Mesma área:</strong> {area.duplicatas.join(", ")}</div> : null}
        <div><strong>Fonte:</strong> {area.fonte === "FAA" ? "FAA (NMS-API)" : "AISWEB / DECEA"}</div>
        {area.historico ? <div><strong>Histórico:</strong> já expirou ou foi cancelado</div> : null}
        {area.area_aip ? <div><strong>Desenho:</strong> {area.area_aip} do AIP (o NOTAM só traz um círculo)</div> : null}
        <div><strong>Q-line:</strong> {area.q_line || "-"}</div>
        <div><strong>Início:</strong> {area.valid_from || "-"}</div>
        <div><strong>Fim:</strong> {area.valid_to || "-"}</div>
        {area.d ? <div><strong>Horário (D):</strong> {area.d}</div> : null}
        {area.f ? <div><strong>Limite inferior (F):</strong> {area.f}</div> : null}
        {area.g ? <div><strong>Limite superior (G):</strong> {area.g}</div> : null}
        {cruzaRotaManual && <div><strong>Cruza a rota manual</strong></div>}
        <div className="popup-notam-text">{area.texto_notam || "-"}</div>
      </div>
    </Popup>
  )
}

export function NotamAreasLayer(props: CommonProps & { areas: AreaNotamCsv[] }) {
  return (
    <StackedGroup order={STACK.areasNotam}>
      {props.areas.map((area, index) => {
        const chave = areaNotamKey(area)
        const cruzaRotaManual = props.destacadas.has(chave)
        const selecionada = props.selecionada?.tipo === "NOTAM" && props.selecionada.chave === chave

        const comum = {
          pathOptions: estiloArea(corNotam(area), selecionada || cruzaRotaManual),
          eventHandlers: aoClicar(props.onSelecionar, { tipo: "NOTAM", chave, nome: area.nome })
        }

        const conteudo = (
          <>
            <NotamPopup area={area} cruzaRotaManual={cruzaRotaManual} />
            <Tooltip sticky>
              {area.nome}
              {cruzaRotaManual ? " | Cruza a rota manual" : ""}
            </Tooltip>
          </>
        )

        if (hasCircleGeometry(area)) {
          return (
            <Circle key={`${chave}-${index}`} center={area.center} radius={area.radius_m} {...comum}>
              {conteudo}
            </Circle>
          )
        }

        return (
          <Polygon key={`${chave}-${index}`} positions={area.coords_latlon} {...comum}>
            {conteudo}
          </Polygon>
        )
      })}
    </StackedGroup>
  )
}

export function ManualAreasLayer(props: CommonProps & { areas: AreaTemporaria[] }) {
  return (
    <StackedGroup order={STACK.areasManuais}>
      {props.areas.map((area, index) => {
        const chave = areaManualKey(area)
        const cruzaRotaManual = props.destacadas.has(chave)
        const selecionada = props.selecionada?.tipo === "MANUAL" && props.selecionada.chave === chave
        const destacada = selecionada || cruzaRotaManual
        const cor = destacada ? COR_AREA_MANUAL_SELECIONADA : COR_AREA_MANUAL
        const inativa = area.ativa === false

        return (
          <Polygon
            key={`${chave}-${index}`}
            positions={area.coords_latlon}
            pathOptions={{
              color: cor,
              weight: destacada ? 3 : 1.5,
              opacity: inativa && !destacada ? 0.5 : 1,
              dashArray: inativa ? "6 6" : undefined,
              fillColor: cor,
              fillOpacity: inativa ? 0.04 : destacada ? 0.28 : 0.2
            }}
            eventHandlers={aoClicar(props.onSelecionar, { tipo: "MANUAL", chave, nome: area.nome })}
          >
            <Popup>
              <div>
                <div><strong>Nome:</strong> {area.nome}</div>
                {inativa && <div><strong>Desativada</strong> (não desvia nem conta impacto)</div>}
                {cruzaRotaManual && <div><strong>Cruza a rota manual</strong></div>}
              </div>
            </Popup>
            <Tooltip sticky>
              {area.nome}
              {inativa ? " | Desativada" : ""}
              {cruzaRotaManual ? " | Cruza a rota manual" : ""}
            </Tooltip>
          </Polygon>
        )
      })}
    </StackedGroup>
  )
}

export function OperationalAreasLayer({ areas }: { areas: AreaOperacional[] }) {
  return (
    <StackedGroup order={STACK.areasOperacionais}>
      {areas.map((area) => (
        <Polygon
          key={area.id}
          positions={area.coords_latlon}
          pathOptions={{
            color: COR_AREA_OPERACIONAL,
            weight: 2,
            opacity: 1,
            dashArray: "6 4",
            fillColor: COR_AREA_OPERACIONAL,
            fillOpacity: 0.15
          }}
        >
          <Popup>
            <div>
              <div><strong>Área operacional:</strong> {area.nome}</div>
              {area.observacao ? <div>{area.observacao}</div> : null}
              <div>O planejador e a rota manual desviam desta área.</div>
            </div>
          </Popup>
          <Tooltip sticky>Área operacional {area.nome}</Tooltip>
        </Polygon>
      ))}
    </StackedGroup>
  )
}
