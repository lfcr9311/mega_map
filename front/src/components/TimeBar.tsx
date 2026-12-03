import { CalendarDays, ChevronLeft, ChevronRight, Loader2 } from "lucide-react"
import type { Janela } from "../utils/time"

type Props = {
  janela: Janela
  onChange: (janela: Janela) => void
  cobertura: { inicio: string; fim: string } | null
  calculando: boolean
  voosAtivos: number
  notamsAtivos: number
}

const PASSO_MIN = 5

function deslocarDia(dia: string, delta: number) {
  const data = new Date(`${dia}T00:00:00Z`)
  data.setUTCDate(data.getUTCDate() + delta)
  return data.toISOString().slice(0, 10)
}

function formatarMinuto(minuto: number) {
  const h = String(Math.floor(minuto / 60)).padStart(2, "0")
  const m = String(minuto % 60).padStart(2, "0")
  return `${h}:${m}Z`
}

export function TimeBar({ janela, onChange, cobertura, calculando, voosAtivos, notamsAtivos }: Props) {
  const dia = janela.tipo === "todas" ? cobertura?.inicio ?? new Date().toISOString().slice(0, 10) : janela.dia
  const foraDaCobertura = janela.tipo !== "todas" && cobertura && (janela.dia < cobertura.inicio || janela.dia > cobertura.fim)

  return (
    <div className="time-bar" role="group" aria-label="Data e hora da análise">
      <div className="time-bar-row">
        <CalendarDays size={16} aria-hidden="true" />

        <div className="segmented">
          <button
            type="button"
            className={janela.tipo === "todas" ? "active" : ""}
            aria-pressed={janela.tipo === "todas"}
            onClick={() => onChange({ tipo: "todas" })}
          >
            Todas as datas
          </button>
          <button
            type="button"
            className={janela.tipo !== "todas" ? "active" : ""}
            aria-pressed={janela.tipo !== "todas"}
            onClick={() => onChange({ tipo: "dia", dia })}
          >
            Um dia
          </button>
        </div>

        {janela.tipo !== "todas" && (
          <div className="time-bar-day">
            <button type="button" className="icon-btn" aria-label="Dia anterior" onClick={() => onChange({ ...janela, dia: deslocarDia(janela.dia, -1) })}>
              <ChevronLeft size={16} />
            </button>
            <input
              type="date"
              className="input"
              value={janela.dia}
              aria-label="Dia (UTC)"
              onChange={(e) => e.target.value && onChange({ ...janela, dia: e.target.value })}
            />
            <button type="button" className="icon-btn" aria-label="Dia seguinte" onClick={() => onChange({ ...janela, dia: deslocarDia(janela.dia, 1) })}>
              <ChevronRight size={16} />
            </button>
          </div>
        )}

        <span className="time-bar-count" aria-live="polite">
          {calculando ? <Loader2 size={14} className="spin" aria-label="Calculando" /> : null}
          {voosAtivos.toLocaleString("pt-BR")} voos · {notamsAtivos.toLocaleString("pt-BR")} NOTAMs válidos
        </span>
      </div>

      {janela.tipo !== "todas" && (
        <div className="time-bar-row">
          <label className="time-bar-check">
            <input
              type="checkbox"
              checked={janela.tipo === "instante"}
              onChange={(e) =>
                onChange(e.target.checked ? { tipo: "instante", dia: janela.dia, minuto: 12 * 60 } : { tipo: "dia", dia: janela.dia })
              }
            />
            Hora exata
          </label>

          {janela.tipo === "instante" ? (
            <>
              <input
                type="range"
                className="time-bar-slider"
                min={0}
                max={24 * 60 - PASSO_MIN}
                step={PASSO_MIN}
                value={janela.minuto}
                aria-label="Hora (UTC)"
                aria-valuetext={formatarMinuto(janela.minuto)}
                onChange={(e) => onChange({ ...janela, minuto: Number(e.target.value) })}
              />
              <strong className="mono time-bar-hour">{formatarMinuto(janela.minuto)}</strong>
            </>
          ) : (
            <span className="hint">Dia inteiro, 00:00Z a 24:00Z</span>
          )}
        </div>
      )}

      {foraDaCobertura && cobertura ? (
        <div className="time-bar-note">
          O RPL importado vai de {cobertura.inicio.split("-").reverse().join("/")} a{" "}
          {cobertura.fim.split("-").reverse().join("/")}. Nesse dia não há voos.
        </div>
      ) : null}
    </div>
  )
}
