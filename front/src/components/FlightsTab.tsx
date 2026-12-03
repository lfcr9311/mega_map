import { useMemo, useState } from "react"
import { Search, Upload } from "lucide-react"
import type { FiltroImpacto, RotaAnalisada } from "../types"
import { rotaKey } from "../app/keys"
import { formatHhmm } from "../utils/format"
import { VirtualList } from "./VirtualList"

const ALTURA_LINHA = 52

type Props = {
  totalRotas: number
  rotas: RotaAnalisada[]
  filtroImpacto: FiltroImpacto
  setFiltroImpacto: (value: FiltroImpacto) => void
  rotaSelecionadaKey: string | null
  onSelecionarRota: (rota: RotaAnalisada | null) => void
  onImportarRpl: (file: File) => Promise<void>
  ocupado: boolean
}

export function FlightsTab(props: Props) {
  const [busca, setBusca] = useState("")
  const [importando, setImportando] = useState(false)

  const rotasFiltradas = useMemo(() => {
    const termo = busca.trim().toUpperCase()

    return props.rotas
      .filter((rota) => {
        if (!termo) return true
        return [rota.ident, rota.origem, rota.destino].some((valor) =>
          String(valor ?? "").toUpperCase().includes(termo)
        )
      })
      .sort((a, b) =>
        String(a.ident ?? "").localeCompare(String(b.ident ?? "")) ||
        String(a.origem ?? "").localeCompare(String(b.origem ?? "")) ||
        String(a.destino ?? "").localeCompare(String(b.destino ?? ""))
      )
  }, [props.rotas, busca])

  async function importar(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return

    setImportando(true)
    try {
      await props.onImportarRpl(file)
    } finally {
      setImportando(false)
    }
  }

  const bloqueado = props.ocupado || importando

  return (
    <div className="tab-fill">
      <div className="tab-toolbar">
        <label className={`btn btn-secondary btn-file ${bloqueado ? "disabled" : ""}`}>
          <Upload size={15} />
          {importando ? "Importando planilha..." : "Importar planilha RPL (.xlsx)"}
          <input type="file" accept=".xlsx,.xls" onChange={(e) => void importar(e)} disabled={bloqueado} />
        </label>

        <div className="search">
          <Search size={15} aria-hidden="true" />
          <input
            className="input"
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Voo, origem ou destino"
            aria-label="Buscar voo"
          />
        </div>

        <label className="label" htmlFor="filtro-impacto">Impacto</label>
        <select
          id="filtro-impacto"
          className="select"
          value={props.filtroImpacto}
          onChange={(e) => props.setFiltroImpacto(e.target.value as FiltroImpacto)}
        >
          <option value="TODAS">Todos os voos</option>
          <option value="IMPACTADAS">Impactados por NOTAM</option>
          <option value="CRUZA">Cruzam NOTAM sem impacto</option>
          <option value="LIVRE">Não cruzam NOTAM</option>
        </select>

        <div className="list-count">
          {rotasFiltradas.length.toLocaleString("pt-BR")} de {props.totalRotas.toLocaleString("pt-BR")} voos
        </div>
      </div>

      {props.totalRotas === 0 ? (
        <div className="empty">Nenhum voo carregado. Importe a planilha RPL para começar.</div>
      ) : rotasFiltradas.length === 0 ? (
        <div className="empty">Nenhum voo com esse filtro.</div>
      ) : (
        <VirtualList
          className="flight-list"
          items={rotasFiltradas}
          rowHeight={ALTURA_LINHA}
          itemKey={(rota, index) => `${rotaKey(rota)}-${index}`}
          renderRow={(rota) => {
            const ativa = props.rotaSelecionadaKey === rotaKey(rota)

            return (
              <button
                type="button"
                className={`flight-row ${ativa ? "active" : ""}`}
                aria-pressed={ativa}
                onClick={() => props.onSelecionarRota(ativa ? null : rota)}
              >
                <span className="flight-ident mono">{rota.ident || "-"}</span>
                <span className="flight-leg mono">{rota.origem} → {rota.destino}</span>
                <span className="flight-meta">
                  {formatHhmm(rota.eobt)} · {rota.tipo_anv || "-"}
                </span>
                {rota.impactada ? (
                  <span className="badge badge-impact">Impactado</span>
                ) : rota.status === "CRUZA" ? (
                  <span className="badge badge-cross" title="Cruza NOTAM fora da altitude ou do horário">Cruza</span>
                ) : null}
              </button>
            )
          }}
        />
      )}
    </div>
  )
}
