import { Clock, Download, Printer } from "lucide-react"
import type { AreaNotamCsv, RotaAnalisada } from "../types"
import { exportarRelatorioCsv, imprimirRelatorio } from "../utils/relatorio"
import { rotaKey } from "../app/keys"

export type VooProximo = {
  rota: RotaAnalisada
  decolagem: number
  notams: string[]
  chaves?: string[]
}

const HORIZONTES = [6, 12, 24]

type Props = {
  voos: VooProximo[]
  inicio: number
  aoVivo: boolean
  horas: number
  onHorasChange: (horas: number) => void
  onInicioChange: (inicio: number | null) => void
  onSelecionarRota: (rota: RotaAnalisada, decolagem: number) => void
  calculando: boolean
  notamsPorChave: Map<string, AreaNotamCsv>
}

function hhmm(ms: number) {
  return new Date(ms).toISOString().slice(11, 16) + "Z"
}

function dataHora(ms: number) {
  const d = new Date(ms)
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")} ${hhmm(ms)}`
}

function faltam(ms: number, agora: number) {
  const min = Math.round((ms - agora) / 60_000)
  if (min <= 0) return "no ar"
  if (min < 60) return `em ${min} min`
  return `em ${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`
}

const paraInput = (ms: number) => new Date(ms).toISOString().slice(0, 16)

const linhasRelatorio = (props: Props) =>
  props.voos.map((v) => ({ rota: v.rota, decolagem: v.decolagem, chaves: v.chaves ?? v.notams }))

const periodo = (props: Props) => `${dataHora(props.inicio)} a ${dataHora(props.inicio + props.horas * 3_600_000)}`

export function UpcomingTab(props: Props) {
  return (
    <div className="tab-fill">
      <div className="tab-toolbar">
        <div className="segmented" role="radiogroup" aria-label="Horizonte">
          {HORIZONTES.map((h) => (
            <button
              key={h}
              type="button"
              role="radio"
              aria-checked={props.horas === h}
              className={props.horas === h ? "active" : ""}
              onClick={() => props.onHorasChange(h)}
            >
              Próximas {h} h
            </button>
          ))}
        </div>

        <div className="refresh-row">
          <label className="label" htmlFor="proximas-inicio">A partir de (UTC)</label>
          {!props.aoVivo ? (
            <button type="button" className="btn btn-ghost btn-small" onClick={() => props.onInicioChange(null)}>
              <Clock size={14} /> Voltar para agora
            </button>
          ) : null}
        </div>
        <input
          id="proximas-inicio"
          type="datetime-local"
          className="input"
          value={paraInput(props.inicio)}
          onChange={(e) => {
            const ms = Date.parse(`${e.target.value}:00Z`)
            if (Number.isFinite(ms)) props.onInicioChange(ms)
          }}
        />

        <div className="button-row">
          <button
            type="button"
            className="btn btn-secondary btn-small"
            disabled={props.voos.length === 0}
            onClick={() => imprimirRelatorio(linhasRelatorio(props), props.notamsPorChave, periodo(props))}
          >
            <Printer size={14} /> Imprimir / PDF
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-small"
            disabled={props.voos.length === 0}
            onClick={() => exportarRelatorioCsv(linhasRelatorio(props), props.notamsPorChave, periodo(props))}
          >
            <Download size={14} /> CSV
          </button>
        </div>

        <div className="list-count">
          {props.calculando
            ? "Calculando..."
            : `${props.voos.length} voo${props.voos.length === 1 ? "" : "s"} impactado${props.voos.length === 1 ? "" : "s"} por NOTAM até ${dataHora(props.inicio + props.horas * 3_600_000)}`}
        </div>
      </div>

      {props.voos.length === 0 ? (
        <div className="empty">
          Nenhum voo impactado por NOTAM nesse período. Se o RPL importado não cobre essas datas, importe uma planilha atual.
        </div>
      ) : (
        <ul className="plain-list upcoming-list">
          {props.voos.map(({ rota, decolagem, notams }) => (
            <li key={`${rotaKey(rota)}-${decolagem}`}>
              <button type="button" className="upcoming-row" onClick={() => props.onSelecionarRota(rota, decolagem)}>
                <span className="upcoming-time mono">
                  {dataHora(decolagem)}
                  <small>{props.aoVivo ? faltam(decolagem, Date.now()) : ""}</small>
                </span>
                <span className="upcoming-main">
                  <span className="mono">
                    <strong>{rota.ident}</strong> {rota.origem} → {rota.destino}
                  </span>
                  <span className="notam-tags">
                    {notams.slice(0, 4).map((n) => (
                      <span key={n} className="badge badge-impact">{n}</span>
                    ))}
                    {notams.length > 4 ? <span className="badge">+{notams.length - 4}</span> : null}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
