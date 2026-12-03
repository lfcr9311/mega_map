import { useState } from "react"
import type { ManualRoute } from "../hooks/useManualRoute"
import { plannerApi } from "../services/plannerApi"
import type { AreaNotamCsv } from "../types"
import { notamsParaDesvio } from "../utils/plannerNotams"
import { RouteFirsPanel } from "./RouteFirsPanel"
import { SectionCard } from "./SectionCard"

type Props = { manualRoute: ManualRoute; source: string | null; notams: AreaNotamCsv[] }

type Desvio = "AMBAS" | "MANUAL" | "NOTAM" | "NENHUM"

const DESVIAR_DE: Record<Desvio, ("NOTAM" | "MANUAL")[]> = {
  AMBAS: ["NOTAM", "MANUAL"],
  MANUAL: ["MANUAL"],
  NOTAM: ["NOTAM"],
  NENHUM: []
}

async function notamsDoVoo(p: {
  source: string | null
  notams: AreaNotamCsv[]
  origem: string
  destino: string
  hora: string
  nivel: string
}): Promise<{ ids?: string[]; resumo: string }> {
  const hoje = new Date().toISOString().slice(0, 10)
  const decolagem = p.hora.length === 4 ? Date.parse(`${hoje}T${p.hora.slice(0, 2)}:${p.hora.slice(2)}:00Z`) : null
  const nivelFt = p.nivel ? Number(p.nivel) * 100 : null
  if (decolagem === null && nivelFt === null) {
    return { resumo: p.notams.length ? `Desvia de todos os ${p.notams.length} NOTAMs (informe decolagem ou nível para filtrar).` : "" }
  }

  const coords = await Promise.all(
    [p.origem, p.destino].map((icao) =>
      plannerApi.airport(p.source, icao).then(
        (a): [number, number] => [a.lat, a.lon],
        () => null
      )
    )
  )
  const escolha = notamsParaDesvio(p.notams, {
    decolagem: Number.isFinite(decolagem) ? decolagem : null,
    nivelFt: nivelFt !== null && Number.isFinite(nivelFt) ? nivelFt : null,
    origem: coords[0],
    destino: coords[1]
  })
  if (!escolha) return { resumo: "" }
  return {
    ids: escolha.ids,
    resumo: `Desvia de ${escolha.ids.length} de ${escolha.total} NOTAMs: os ativos no horário e na altitude do voo.`
  }
}

export function ManualRouteSection({ manualRoute, source, notams }: Props) {
  const [origem, setOrigem] = useState("")
  const [destino, setDestino] = useState("")
  const [rota, setRota] = useState("")
  const [horarioDecolagem, setHorarioDecolagem] = useState("")
  const [velocidadeMedia, setVelocidadeMedia] = useState("")
  const [nivel, setNivel] = useState("")
  const [desvio, setDesvio] = useState<Desvio>("AMBAS")
  const [resumoDesvio, setResumoDesvio] = useState("")
  const [enviado, setEnviado] = useState<{ horario?: string; velocidade?: number }>({})

  const resultado = manualRoute.rota
  const incompleto = !origem.trim() || !destino.trim()

  return (
    <SectionCard title="Rota manual">
      <p className="hint">
        Informe a rota como no plano de voo. Os trechos que entram nas áreas escolhidas em "Desviar de" são trocados por um
        desvio por fixos (aerovia ou DCT).
      </p>

      <form
        onSubmit={async (e) => {
          e.preventDefault()
          setEnviado({ horario: horarioDecolagem || undefined, velocidade: velocidadeMedia ? Number(velocidadeMedia) : undefined })
          const desviarDe = DESVIAR_DE[desvio]
          const filtro = desviarDe.includes("NOTAM")
            ? await notamsDoVoo({ source, notams, origem: origem.trim(), destino: destino.trim(), hora: horarioDecolagem, nivel })
            : { resumo: "" }
          setResumoDesvio(filtro.resumo)
          void manualRoute.gerar({
            origem: origem.trim(),
            destino: destino.trim(),
            rota: rota.trim(),
            horario_decolagem: horarioDecolagem || undefined,
            velocidade_media_kt: velocidadeMedia ? Number(velocidadeMedia) : undefined,
            desviar: desviarDe.length > 0,
            desviar_de: desviarDe,
            avoid_notam_ids: filtro.ids
          })
        }}
      >
        <div className="field-row">
          <div>
            <label className="label" htmlFor="manual-origem">Origem</label>
            <input
              id="manual-origem"
              className="input mono"
              value={origem}
              onChange={(e) => setOrigem(e.target.value.toUpperCase())}
              placeholder="SBGR"
              maxLength={4}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <div>
            <label className="label" htmlFor="manual-destino">Destino</label>
            <input
              id="manual-destino"
              className="input mono"
              value={destino}
              onChange={(e) => setDestino(e.target.value.toUpperCase())}
              placeholder="SBRF"
              maxLength={4}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
        </div>

        <label className="label" htmlFor="manual-rota">Rota</label>
        <textarea
          id="manual-rota"
          className="textarea mono"
          value={rota}
          onChange={(e) => setRota(e.target.value.toUpperCase())}
          placeholder="NIBRU UZ171 KEVUN"
          spellCheck={false}
        />

        <div className="field-row">
          <div>
            <label className="label" htmlFor="manual-horario">Decolagem (UTC, HHMM)</label>
            <input
              id="manual-horario"
              className="input mono"
              value={horarioDecolagem}
              onChange={(e) => setHorarioDecolagem(e.target.value.replace(/\D/g, "").slice(0, 4))}
              placeholder="1830"
              inputMode="numeric"
            />
          </div>
          <div>
            <label className="label" htmlFor="manual-velocidade">Velocidade média (kt)</label>
            <input
              id="manual-velocidade"
              className="input mono"
              value={velocidadeMedia}
              onChange={(e) => setVelocidadeMedia(e.target.value.replace(/[^\d.]/g, ""))}
              placeholder="420"
              inputMode="decimal"
            />
          </div>
        </div>

        <div className="field-row">
          <div>
            <label className="label" htmlFor="manual-nivel">Nível (FL)</label>
            <input
              id="manual-nivel"
              className="input mono"
              value={nivel}
              onChange={(e) => setNivel(e.target.value.replace(/\D/g, "").slice(0, 3))}
              placeholder="350"
              inputMode="numeric"
            />
          </div>
          <div>
            <label className="label" htmlFor="manual-desvio">Desviar de</label>
            <select
              id="manual-desvio"
              className="select"
              value={desvio}
              onChange={(e) => setDesvio(e.target.value as Desvio)}
            >
              <option value="AMBAS">Áreas manuais e NOTAM</option>
              <option value="MANUAL">Só áreas manuais</option>
              <option value="NOTAM">Só NOTAM</option>
              <option value="NENHUM">Não desviar</option>
            </select>
          </div>
        </div>

        <div className="button-row">
          <button type="submit" className="btn btn-primary" disabled={manualRoute.carregando || incompleto}>
            {manualRoute.carregando ? "Gerando..." : "Gerar rota"}
          </button>
          <button type="button" className="btn btn-secondary" onClick={manualRoute.limpar} disabled={!resultado}>
            Limpar
          </button>
        </div>
      </form>

      {manualRoute.erro ? <div className="alert alert-error">{manualRoute.erro}</div> : null}

      {resultado ? (
        <dl className="facts">
          <div><dt>Distância</dt><dd>{resultado.distancia_total_nm} NM</dd></div>
          <div><dt>Pontos</dt><dd>{resultado.coords_latlon.length}</dd></div>
          <div className="facts-wide"><dt>Resolvido</dt><dd className="mono">{resultado.pontos_resolvidos.join(" → ")}</dd></div>
        </dl>
      ) : null}

      {resultado && resumoDesvio ? <p className="hint">{resumoDesvio}</p> : null}

      {resultado?.desvio?.trechos.length ? (
        <div className="alert alert-warning">
          <strong>
            Rota desviada: {resultado.desvio.distancia_original_nm} → {resultado.distancia_total_nm} NM
          </strong>
          <ul className="detour-list">
            {resultado.desvio.trechos.map((t, i) => (
              <li key={i}>
                <span className="mono">{t.rota}</span>
                <span className="area-row-meta"> evita {t.areas.join(", ")}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {resultado?.desvio?.avisos.map((aviso, i) => (
        <div key={i} className="alert alert-error">{aviso}</div>
      ))}

      <RouteFirsPanel
        coords={resultado?.coords_latlon ?? null}
        horarioDecolagem={enviado.horario}
        velocidadeKt={enviado.velocidade}
      />
    </SectionCard>
  )
}
