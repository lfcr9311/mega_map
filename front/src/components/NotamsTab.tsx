import { useMemo, useState } from "react"
import { RefreshCw, Search } from "lucide-react"
import type { AreaNotamCsv } from "../types"
import type { AreaMapaSelecionada, AreaSelecionadaNaoNula } from "../app/types"
import { areaNotamKey } from "../app/keys"
import { isUpperLimitHigh } from "../utils/notam"
import { normalizarTexto } from "../utils/normalizers"

type Filtro = "TODOS" | "NAO_LIDOS" | "LIDOS"

const FILTROS: { id: Filtro; rotulo: string }[] = [
  { id: "TODOS", rotulo: "Todos" },
  { id: "NAO_LIDOS", rotulo: "Não lidos" },
  { id: "LIDOS", rotulo: "Lidos" }
]

type Props = {
  notams: AreaNotamCsv[]
  salvando: Set<string>
  areaSelecionada: AreaMapaSelecionada
  onSelecionarArea: (area: AreaSelecionadaNaoNula) => void
  onMarcarLido: (notam: AreaNotamCsv, lido: boolean) => void
  ativos: Set<string> | null
  novos: Set<string>
  atualizadoEm: Date | null
  carregando: boolean
  erro: string
  onAtualizar: () => void
  comentarios?: Map<string, unknown[]>
}

export function NotamsTab({
  notams,
  salvando,
  areaSelecionada,
  onSelecionarArea,
  onMarcarLido,
  ativos,
  novos,
  atualizadoEm,
  carregando,
  erro,
  onAtualizar,
  comentarios
}: Props) {
  const [filtro, setFiltro] = useState<Filtro>("TODOS")
  const [busca, setBusca] = useState("")

  const lidos = useMemo(() => notams.filter((notam) => notam.lido).length, [notams])

  const lista = useMemo(() => {
    const termo = normalizarTexto(busca)

    return notams.filter((notam) => {
      if (filtro === "LIDOS" && !notam.lido) return false
      if (filtro === "NAO_LIDOS" && notam.lido) return false
      if (!termo) return true

      return [notam.numero_notam, notam.nome, notam.fir_match, notam.area_type, ...(notam.duplicatas ?? [])].some((valor) =>
        normalizarTexto(valor).includes(termo)
      )
    })
  }, [notams, filtro, busca])

  const contagem: Record<Filtro, number> = {
    TODOS: notams.length,
    NAO_LIDOS: notams.length - lidos,
    LIDOS: lidos
  }

  return (
    <div className="tab-fill">
      <div className="tab-toolbar">
        <div className="refresh-row">
          <span className="hint">
            {erro
              ? `Falha ao atualizar: ${erro}`
              : atualizadoEm
                ? `Atualizado às ${atualizadoEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}; de novo a cada 5 min`
                : "Buscando NOTAMs..."}
          </span>
          <button type="button" className="btn btn-ghost btn-small" onClick={onAtualizar} disabled={carregando}>
            <RefreshCw size={14} className={carregando ? "spin" : ""} />
            Atualizar
          </button>
        </div>

        <div className="search">
          <Search size={15} aria-hidden="true" />
          <input
            className="input"
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Número, nome, FIR ou tipo"
            aria-label="Buscar NOTAM"
          />
        </div>

        <div className="segmented" role="radiogroup" aria-label="Filtrar por leitura">
          {FILTROS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={filtro === item.id}
              className={filtro === item.id ? "active" : ""}
              onClick={() => setFiltro(item.id)}
            >
              {item.rotulo} <span className="segmented-count">{contagem[item.id]}</span>
            </button>
          ))}
        </div>
      </div>

      {notams.length === 0 ? (
        <div className="empty">Nenhum NOTAM com área recebido do AISWEB.</div>
      ) : lista.length === 0 ? (
        <div className="empty">Nenhum NOTAM com esse filtro.</div>
      ) : (
        <ul className="notam-list">
          {lista.map((notam, index) => {
            const chave = areaNotamKey(notam)
            const ativo = areaSelecionada?.tipo === "NOTAM" && areaSelecionada.chave === chave
            const numero = notam.numero_notam || notam.nome || "-"

            return (
              <li key={`${chave}-${index}`} className={`notam-row ${ativo ? "active" : ""} ${notam.lido ? "lido" : ""}`}>
                <input
                  type="checkbox"
                  checked={!!notam.lido}
                  disabled={salvando.has(chave)}
                  onChange={(e) => onMarcarLido(notam, e.target.checked)}
                  aria-label={`Marcar ${numero} como lido`}
                  title="Marcar como lido"
                />

                <button
                  type="button"
                  className="notam-row-main"
                  aria-pressed={ativo}
                  onClick={() => onSelecionarArea({ tipo: "NOTAM", chave, nome: notam.nome })}
                >
                  <span className="notam-id mono">{numero}</span>
                  {notam.nome && notam.nome !== numero ? <span className="notam-name">{notam.nome}</span> : null}
                  <span className="notam-tags">
                    <span className="badge">FIR {notam.fir_match || "-"}</span>
                    {notam.area_type ? <span className="badge">{notam.area_type}</span> : null}
                    {notam.geometry_type === "CIRCLE" ? (
                      <span className="badge">raio {Math.round((notam.radius_m ?? 0) / 1852)} NM</span>
                    ) : null}
                    {isUpperLimitHigh(notam) ? <span className="badge badge-high">acima de 10.000 ft</span> : null}
                    {notam.duplicatas?.length ? (
                      <span className="badge" title={`Mesma área: ${notam.duplicatas.join(", ")}`}>
                        +{notam.duplicatas.length} iguais
                      </span>
                    ) : null}
                    {notam.historico ? (
                      <span className="badge badge-off" title={notam.visto_ate ? `Visto pela última vez em ${notam.visto_ate.slice(0, 16).replace("T", " ")}Z` : undefined}>
                        histórico
                      </span>
                    ) : null}
                    {novos.has(chave) ? <span className="badge badge-new">novo</span> : null}
                    {comentarios?.get(notam.numero_notam?.toUpperCase())?.length ? (
                      <span className="badge" title="Comentários da equipe">
                        {comentarios.get(notam.numero_notam.toUpperCase())!.length} coment.
                      </span>
                    ) : null}
                    {ativos && !ativos.has(chave) ? <span className="badge badge-off">fora do período</span> : null}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
