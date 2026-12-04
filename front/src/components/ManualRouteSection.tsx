import { useEffect, useState } from "react"
import type { ManualRoute } from "../hooks/useManualRoute"
import { plannerApi, type Procedure } from "../services/plannerApi"
import type { AreaNotamCsv } from "../types"
import { DESVIAR_DE, notamsParaDesvio, OPCOES_DESVIO, type DesvioAreas } from "../utils/plannerNotams"
import { distanceMeters } from "../utils/geometry"
import { RouteFirsPanel } from "./RouteFirsPanel"
import { SectionCard } from "./SectionCard"

type Props = { manualRoute: ManualRoute; source: string | null; notams: AreaNotamCsv[] }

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

const AUTO = "auto"

function useProcedimentos(source: string | null, icao: string, tipo: "SID" | "STAR", pista: string) {
  const [pistas, setPistas] = useState<string[]>([])
  const [procs, setProcs] = useState<Procedure[]>([])
  const valido = /^[A-Z]{4}$/.test(icao)

  useEffect(() => {
    setPistas([])
    if (!valido) return
    let vivo = true
    plannerApi.airport(source, icao).then(
      (a) => vivo && setPistas([...new Set(a.runways.map((r) => r.ident))]),
      () => undefined
    )
    return () => {
      vivo = false
    }
  }, [source, icao, valido])

  useEffect(() => {
    setProcs([])
    if (!valido) return
    let vivo = true
    plannerApi.procedures(source, icao, tipo, pista || null).then(
      (lista) => vivo && setProcs(lista),
      () => undefined
    )
    return () => {
      vivo = false
    }
  }, [source, icao, tipo, pista, valido])

  return { pistas, procs }
}

function SeletorProcedimento(props: {
  tipo: "SID" | "STAR"
  pistas: string[]
  procs: Procedure[]
  pista: string
  setPista: (v: string) => void
  valor: string
  setValor: (v: string) => void
}) {
  const { tipo, pistas, procs } = props
  const lado = tipo === "SID" ? "saida" : "chegada"
  if (!pistas.length && !procs.length) return null
  return (
    <div className="field-row">
      <div>
        <label className="label" htmlFor={`manual-pista-${lado}`}>Pista de {tipo === "SID" ? "saída" : "chegada"}</label>
        <select
          id={`manual-pista-${lado}`}
          className="select"
          value={props.pista}
          onChange={(e) => props.setPista(e.target.value)}
        >
          <option value="">Qualquer</option>
          {pistas.map((p) => (
            <option key={p} value={p}>RWY {p}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor={`manual-${tipo.toLowerCase()}`}>{tipo}</label>
        <select
          id={`manual-${tipo.toLowerCase()}`}
          className="select"
          value={props.valor}
          onChange={(e) => props.setValor(e.target.value)}
          disabled={!procs.length}
        >
          <option value="">Sem {tipo}</option>
          <option value={AUTO}>Automática ({tipo === "SID" ? "termina no 1º fixo" : "começa no último fixo"})</option>
          {procs.map((p) => (
            <option key={p.key} value={p.key}>{p.label}</option>
          ))}
        </select>
      </div>
    </div>
  )
}

function ortodromicaNm(coords: [number, number][]): number {
  if (coords.length < 2) return 0
  return distanceMeters(coords[0], coords[coords.length - 1]) / 1852
}

function linhaProcedimento(tipo: string, p: { nome: string; transicao: string; pista: string | null; pontos: string[] }) {
  return `${tipo} ${p.nome}${p.pista ? ` (RWY ${p.pista})` : ""}: ${p.pontos.join(" ")}`
}

export function ManualRouteSection({ manualRoute, source, notams }: Props) {
  const [origem, setOrigem] = useState("")
  const [destino, setDestino] = useState("")
  const [rota, setRota] = useState("")
  const [horarioDecolagem, setHorarioDecolagem] = useState("")
  const [velocidadeMedia, setVelocidadeMedia] = useState("")
  const [nivel, setNivel] = useState("")
  const [desvio, setDesvio] = useState<DesvioAreas>("AMBAS")
  const [resumoDesvio, setResumoDesvio] = useState("")
  const [enviado, setEnviado] = useState<{ horario?: string; velocidade?: number }>({})
  const [pistaSaida, setPistaSaida] = useState("")
  const [pistaChegada, setPistaChegada] = useState("")
  const [sid, setSid] = useState("")
  const [star, setStar] = useState("")
  const saida = useProcedimentos(source, origem.trim(), "SID", pistaSaida)
  const chegada = useProcedimentos(source, destino.trim(), "STAR", pistaChegada)

  useEffect(() => {
    setPistaSaida("")
    setSid("")
  }, [origem, source])

  useEffect(() => {
    setPistaChegada("")
    setStar("")
  }, [destino, source])

  useEffect(() => {
    if (sid && sid !== AUTO && saida.procs.length && !saida.procs.some((p) => p.key === sid)) setSid("")
  }, [saida.procs, sid])

  useEffect(() => {
    if (star && star !== AUTO && chegada.procs.length && !chegada.procs.some((p) => p.key === star)) setStar("")
  }, [chegada.procs, star])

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
            avoid_notam_ids: filtro.ids,
            pista_saida: pistaSaida || null,
            pista_chegada: pistaChegada || null,
            sid: sid || null,
            star: star || null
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

        <SeletorProcedimento
          tipo="SID"
          pistas={saida.pistas}
          procs={saida.procs}
          pista={pistaSaida}
          setPista={setPistaSaida}
          valor={sid}
          setValor={setSid}
        />
        <SeletorProcedimento
          tipo="STAR"
          pistas={chegada.pistas}
          procs={chegada.procs}
          pista={pistaChegada}
          setPista={setPistaChegada}
          valor={star}
          setValor={setStar}
        />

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
              onChange={(e) => setDesvio(e.target.value as DesvioAreas)}
            >
              {OPCOES_DESVIO.map((o) => (
                <option key={o.valor} value={o.valor}>{o.rotulo}</option>
              ))}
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
        <div className="planner-stats">
          <div><strong>{Math.round(resultado.distancia_total_nm).toLocaleString("pt-BR")}</strong><span>NM</span></div>
          <div>
            <strong>
              {(() => {
                const reta = ortodromicaNm(resultado.coords_latlon)
                return reta > 0 ? `+${((resultado.distancia_total_nm / reta - 1) * 100).toFixed(1)}%` : "0.0%"
              })()}
            </strong>
            <span>vs ortodrômica</span>
          </div>
          <div><strong>{Math.max(resultado.coords_latlon.length - 1, 0)}</strong><span>pernas</span></div>
        </div>
      ) : null}

      {resultado ? (
        <dl className="facts">
          <div className="facts-wide"><dt>Resolvido</dt><dd className="mono">{resultado.pontos_resolvidos.join(" → ")}</dd></div>
          {resultado.procedimentos?.sid ? (
            <div className="facts-wide"><dt>SID</dt><dd className="mono">{linhaProcedimento("", resultado.procedimentos.sid).trim()}</dd></div>
          ) : null}
          {resultado.procedimentos?.star ? (
            <div className="facts-wide"><dt>STAR</dt><dd className="mono">{linhaProcedimento("", resultado.procedimentos.star).trim()}</dd></div>
          ) : null}
        </dl>
      ) : null}

      {resultado?.procedimentos?.avisos.map((aviso, i) => (
        <div key={`proc-${i}`} className="alert alert-warning">{aviso}</div>
      ))}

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
