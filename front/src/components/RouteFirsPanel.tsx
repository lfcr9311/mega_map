import { useState } from "react"
import { useFirsDaRota } from "../hooks/useFirsDaRota"
import type { FirInfo, FirNaRota } from "../services/api"
import type { LatLon } from "../types"

type Props = {
  coords: LatLon[] | null
  horarioDecolagem?: string
  velocidadeKt?: number
}

function formatarHora(hhmm?: string, dias?: number) {
  if (!hhmm) return ""
  return `${hhmm.slice(0, 2)}:${hhmm.slice(2)}Z${dias ? ` (+${dias}d)` : ""}`
}

const nm = (valor: number) => `${Math.round(valor).toLocaleString("pt-BR")} NM`

function FirInfoBadge({ info }: { info: FirInfo | null }) {
  const itens = info?.itens ?? []
  if (!itens.length) return <span className="badge badge-off">sem info</span>
  if (itens.some((i) => i.destaque)) return <span className="badge badge-impact">atenção</span>
  return <span className="badge">{itens.length} info</span>
}

function FirInfoBody({ ident, info }: { ident: string; info: FirInfo | null }) {
  const itens = info?.itens ?? []
  return (
    <>
      {itens.length ? (
        <dl className="route-fir-info">
          {itens.map((item, k) => (
            <div key={k} className={item.destaque ? "is-destaque" : undefined}>
              {item.titulo ? <dt>{item.titulo}</dt> : null}
              <dd>{item.texto}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="hint">Nenhuma informação cadastrada para {ident}.</p>
      )}
      {info?.fonte || info?.atualizado_em ? (
        <p className="route-fir-fonte">
          {[info.fonte, info.atualizado_em ? `atualizado em ${info.atualizado_em}` : ""].filter(Boolean).join(" · ")}
        </p>
      ) : null}
    </>
  )
}

function FirItem({ fir }: { fir: FirNaRota }) {
  const [aberto, setAberto] = useState(() => (fir.info?.itens.length ?? 0) > 0)

  return (
    <li className="route-fir">
      <button type="button" className="route-fir-head" onClick={() => setAberto((v) => !v)} aria-expanded={aberto}>
        <span className="route-fir-ordem">{fir.ordem}</span>
        <span className="route-fir-main">
          <span>
            <strong className="mono">{fir.ident}</strong> {fir.nome}
            {fir.pais ? <span className="route-fir-pais"> · {fir.pais}</span> : null}
          </span>
          <span className="route-fir-meta">
            {fir.horario_entrada
              ? `${formatarHora(fir.horario_entrada, fir.dias_entrada)} → ${formatarHora(fir.horario_saida)} · `
              : `do NM ${Math.round(fir.entrada_nm)} ao ${Math.round(fir.saida_nm)} · `}
            {nm(fir.distancia_nm)}
          </span>
        </span>
        <FirInfoBadge info={fir.info} />
      </button>

      {aberto ? (
        <div className="route-fir-body">
          <FirInfoBody ident={fir.ident} info={fir.info} />
          {fir.fonte === "VATSpy" ? (
            <p className="route-fir-fonte">Limites da FIR pelo VATSpy (não oficial).</p>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}

export function RouteFirsPanel({ coords, horarioDecolagem, velocidadeKt }: Props) {
  const { dados, carregando, erro } = useFirsDaRota(coords, horarioDecolagem, velocidadeKt)

  return (
    <div className="route-firs">
      <h4 className="route-firs-title">
        FIRs atravessadas{dados ? ` (${dados.firs.length})` : ""}
        {carregando ? <span className="route-firs-loading"> · calculando...</span> : null}
      </h4>
      {!coords || coords.length < 2 ? <p className="hint">Gere uma rota para ver as FIRs que ela atravessa.</p> : null}
      {erro ? <div className="alert alert-error">{erro}</div> : null}
      {dados && dados.firs.length === 0 ? <p className="hint">A rota não passa por nenhuma FIR conhecida.</p> : null}
      {dados?.firs.length ? (
        <ol className="route-fir-list">
          {dados.firs.map((fir) => (
            <FirItem key={`${fir.ordem}-${fir.ident}`} fir={fir} />
          ))}
        </ol>
      ) : null}
      {dados && dados.sem_fir_nm >= 20 ? (
        <p className="hint">{nm(dados.sem_fir_nm)} da rota ficam fora das FIRs conhecidas (falha entre os limites das fontes).</p>
      ) : null}
    </div>
  )
}
