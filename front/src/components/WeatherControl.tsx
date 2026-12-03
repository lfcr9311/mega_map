import { useEffect, useState } from "react"
import { CloudRain } from "lucide-react"
import { getStatusTempo, type StatusTempo } from "../services/api"

const ROTULOS: Record<string, string> = {
  precipitationIntensity: "Chuva",
  cloudCover: "Nuvens",
  windSpeed: "Vento",
  windGust: "Rajadas",
  temperature: "Temperatura",
  visibility: "Visibilidade"
}

type Props = {
  campo: string
  onCampoChange: (campo: string) => void
  horario: string
  onStatus: (status: StatusTempo | null) => void
}

const horarioLegivel = (h: string) =>
  h === "now" ? "agora" : `${h.slice(8, 10)}/${h.slice(5, 7)} ${h.slice(11, 13)}:00Z`

export function WeatherControl({ campo, onCampoChange, horario, onStatus }: Props) {
  const [status, setStatus] = useState<StatusTempo | null>(null)

  useEffect(() => {
    let ativo = true
    const carregar = () =>
      getStatusTempo()
        .then((s) => {
          if (!ativo) return
          setStatus(s)
          onStatus(s)
        })
        .catch(() => ativo && onStatus(null))
    void carregar()
    const timer = window.setInterval(carregar, 60_000)
    return () => {
      ativo = false
      window.clearInterval(timer)
    }
  }, [onStatus])

  return (
    <div className="weather-control">
      <div className="weather-control-head">
        <CloudRain size={14} />
        {(status?.campos.length ?? 1) > 1 ? (
          <select value={campo} onChange={(e) => onCampoChange(e.target.value)} aria-label="Dado meteorológico">
            {status!.campos.map((c) => (
              <option key={c} value={c}>{ROTULOS[c] ?? c}</option>
            ))}
          </select>
        ) : (
          <strong>{ROTULOS[campo] ?? campo}</strong>
        )}
        <span className="weather-control-time">
          {status && !status.atualizar
            ? status.congelado[campo]
              ? `fixa: ${horarioLegivel(status.congelado[campo]!)}`
              : "fixa: busca 1 vez"
            : horarioLegivel(horario)}
        </span>
      </div>
      {status && !status.configurado ? (
        <div className="weather-control-warn">Sem chave do Tomorrow.io (TOMORROW_API_KEY no back).</div>
      ) : null}
      {status?.motivo_pausa ? <div className="weather-control-warn">Pausado: {status.motivo_pausa}</div> : null}
      {status?.configurado ? (
        <div className="weather-control-usage">
          Cota: hoje {status.uso.dia}/{status.limites.dia} · hora {status.uso.hora}/{status.limites.hora}
          {status.uso.dia >= status.limites.dia || status.uso.hora >= status.limites.hora ? " · só cache" : ""}
        </div>
      ) : null}
    </div>
  )
}
