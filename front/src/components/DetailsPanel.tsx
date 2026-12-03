import type { ReactNode } from "react"
import { Download, X } from "lucide-react"
import type { RotaAnalisada } from "../types"
import type { AreaSelecionadaNaoNula } from "../app/types"
import type { ManualRouteResponse } from "../services/api"
import type { AreaImpactada } from "../utils/impact"
import { rotaKey } from "../app/keys"
import { formatHhmm } from "../utils/format"
import { baixarArquivo, nomeDeArquivo, paraCsv } from "../utils/csv"
import { VirtualList } from "./VirtualList"
import { detalheMotivo, rotuloMotivo } from "../utils/impactText"
import type { CruzamentoSemImpactoRota } from "../types"

const TIPO_AREA: Record<AreaSelecionadaNaoNula["tipo"], string> = {
  NOTAM: "NOTAM",
  MANUAL: "Área manual",
  FIXA: "Área permanente"
}

function Painel(props: {
  titulo: string
  subtitulo?: string
  onClose: () => void
  children: ReactNode
  corpoFixo?: boolean
}) {
  return (
    <aside className="details" aria-label={props.titulo}>
      <header className="details-header">
        <div>
          <div className="details-title">{props.titulo}</div>
          {props.subtitulo ? <div className="details-subtitle">{props.subtitulo}</div> : null}
        </div>

        <button type="button" className="icon-btn" aria-label="Fechar" onClick={props.onClose}>
          <X size={18} />
        </button>
      </header>

      <div className={`details-body ${props.corpoFixo ? "details-body-fill" : ""}`}>{props.children}</div>
    </aside>
  )
}

function nomeDaArea(c: CruzamentoSemImpactoRota) {
  return "numero_notam" in c.area && c.area.numero_notam ? c.area.numero_notam : c.area.nome
}

export function RouteDetailsPanel({ rota, onClose }: { rota: RotaAnalisada; onClose: () => void }) {
  const comImpacto = rota.impactos_temporarias.map((item) => item.numero_notam || item.nome)
  const semImpacto = (rota.cruza_sem_impacto ?? []).filter((c) => c.tipo === "NOTAM")
  const permanentes = (rota.cruza_sem_impacto ?? []).filter((c) => c.tipo === "FIXA")

  return (
    <Painel titulo={rota.ident || "Voo"} subtitulo={`${rota.origem} → ${rota.destino}`} onClose={onClose}>
      <dl className="facts">
        <div><dt>Aeronave</dt><dd>{rota.tipo_anv || "-"}</dd></div>
        <div><dt>Nível</dt><dd>{rota.nivel_voo || "-"}</dd></div>
        <div><dt>EOBT</dt><dd>{formatHhmm(rota.eobt)}</dd></div>
        <div><dt>EET</dt><dd>{formatHhmm(rota.eet)}</dd></div>
        <div><dt>ETA</dt><dd>{formatHhmm(rota.eta)}</dd></div>
      </dl>

      <h3 className="details-section">NOTAMs com impacto ({comImpacto.length})</h3>
      {comImpacto.length > 0 ? (
        <ul className="chip-list">
          {comImpacto.map((nome, index) => <li key={`${nome}-${index}`} className="badge badge-impact">{nome}</li>)}
        </ul>
      ) : (
        <div className="empty">Nenhum NOTAM na altitude e no horário deste voo.</div>
      )}

      {semImpacto.length > 0 ? (
        <>
          <h3 className="details-section">NOTAMs cruzados sem impacto ({semImpacto.length})</h3>
          <ul className="plain-list motivo-list">
            {semImpacto.map((c, index) => (
              <li key={`${nomeDaArea(c)}-${index}`}>
                <span>
                  <strong>{nomeDaArea(c)}</strong> <span className="badge badge-cross">{rotuloMotivo(c)}</span>
                </span>
                <span className="motivo-detail">{detalheMotivo(c)}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {permanentes.length > 0 ? (
        <>
          <h3 className="details-section">Áreas permanentes cruzadas ({permanentes.length})</h3>
          <p className="hint">Do AIP. Não contam como impacto; só NOTAM temporário conta.</p>
          <ul className="chip-list">
            {permanentes.map((c, index) => (
              <li key={`${nomeDaArea(c)}-${index}`} className="badge" title={detalheMotivo(c)}>
                {nomeDaArea(c)}
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <h3 className="details-section">Rota</h3>
      <div className="pre">{rota.rota_texto || "-"}</div>

      <h3 className="details-section">Linha RPL</h3>
      <div className="pre">{rota.linha_original || "-"}</div>
    </Painel>
  )
}

export function AreaImpactPanel(props: {
  area: AreaSelecionadaNaoNula
  rotas: RotaAnalisada[]
  onClose: () => void
  onSelecionarRota: (rota: RotaAnalisada) => void
  janelaTexto: string
  cruzamSemImpacto: { rota: RotaAnalisada; cruzamento: CruzamentoSemImpactoRota }[]
  comentarios?: ReactNode
}) {
  function exportar() {
    const csv = paraCsv(
      ["Área", "Voo", "Origem", "Destino", "EOBT", "ETA", "Aeronave", "Nível", "Rota"],
      props.rotas.map((rota) => [
        props.area.nome,
        rota.ident,
        rota.origem,
        rota.destino,
        formatHhmm(rota.eobt),
        formatHhmm(rota.eta),
        rota.tipo_anv,
        rota.nivel_voo,
        rota.rota_texto
      ])
    )
    baixarArquivo(csv, nomeDeArquivo(`voos ${props.area.nome}`))
  }

  return (
    <Painel titulo={props.area.nome} subtitulo={TIPO_AREA[props.area.tipo]} onClose={props.onClose} corpoFixo>
      {props.comentarios}
      <div className="details-toolbar">
        <h3 className="details-section">Voos afetados ({props.rotas.length.toLocaleString("pt-BR")})</h3>
        <button type="button" className="btn btn-ghost btn-small" onClick={exportar} disabled={props.rotas.length === 0}>
          <Download size={14} />
          CSV
        </button>
      </div>
      <p className="hint">{props.janelaTexto}</p>

      {props.rotas.length > 0 ? (
        <VirtualList
          className="details-list"
          items={props.rotas}
          rowHeight={52}
          itemKey={(rota, index) => `${rotaKey(rota)}-${index}`}
          renderRow={(rota) => (
            <button type="button" className="flight-row" onClick={() => props.onSelecionarRota(rota)}>
              <span className="flight-ident mono">{rota.ident || "-"}</span>
              <span className="flight-leg mono">{rota.origem} → {rota.destino}</span>
              <span className="flight-meta">{formatHhmm(rota.eobt)} · {rota.tipo_anv || "-"}</span>
            </button>
          )}
        />
      ) : (
        <div className="empty">Nenhum voo impactado por esta área no período escolhido.</div>
      )}

      {props.cruzamSemImpacto.length > 0 ? (
        <>
          <h3 className="details-section">Cruzam sem impacto ({props.cruzamSemImpacto.length.toLocaleString("pt-BR")})</h3>
          <VirtualList
            className="details-list details-list-secondary"
            items={props.cruzamSemImpacto}
            rowHeight={52}
            itemKey={(item, index) => `${rotaKey(item.rota)}-${index}`}
            renderRow={({ rota, cruzamento }) => (
              <button
                type="button"
                className="flight-row"
                title={detalheMotivo(cruzamento)}
                onClick={() => props.onSelecionarRota(rota)}
              >
                <span className="flight-ident mono">{rota.ident || "-"}</span>
                <span className="flight-leg mono">{rota.origem} → {rota.destino}</span>
                <span className="flight-meta">{rotuloMotivo(cruzamento)}</span>
              </button>
            )}
          />
        </>
      ) : null}
    </Painel>
  )
}

export function ManualRouteImpactPanel(props: {
  rota: ManualRouteResponse
  areas: AreaImpactada[]
  onClose: () => void
}) {
  return (
    <Painel
      titulo="Rota manual"
      subtitulo={`${props.rota.origem} → ${props.rota.destino} · ${props.rota.distancia_total_nm} NM`}
      onClose={props.onClose}
    >
      <h3 className="details-section">Áreas cruzadas ({props.areas.length})</h3>

      {props.areas.length > 0 ? (
        <ul className="plain-list">
          {props.areas.map((area) => (
            <li key={area.chave} className="impact-item">
              <span className={`badge ${area.tipo === "NOTAM" ? "badge-impact" : ""}`}>{TIPO_AREA[area.tipo]}</span>
              <strong>{area.nome}</strong>
              <span className="impact-item-detail">{area.detalhe}</span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="empty">A rota não cruza nenhuma área.</div>
      )}
    </Painel>
  )
}
