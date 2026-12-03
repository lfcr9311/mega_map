import { useMemo, useState } from "react"
import { X } from "lucide-react"
import type { AreaTemporaria, RotaAnalisada } from "../types"
import { rotaKey } from "../app/keys"
import { formatHhmm } from "../utils/format"
import { calcularRelacaoAreasRotas, relacaoParaCsv } from "../utils/areaRouteReport"
import { normalizarTexto } from "../utils/normalizers"

export function AreaRouteReportPanel({
  areas,
  rotas,
  onClose,
  onSelecionarRota
}: {
  areas: AreaTemporaria[]
  rotas: RotaAnalisada[]
  onClose: () => void
  onSelecionarRota: (rota: RotaAnalisada) => void
}) {
  const [filtro, setFiltro] = useState("")

  const relacao = useMemo(() => calcularRelacaoAreasRotas(areas, rotas), [areas, rotas])

  const linhas = useMemo(() => {
    const termo = normalizarTexto(filtro)
    if (!termo) return relacao

    return relacao.filter(({ area, rota }) =>
      [area, rota.ident, rota.origem, rota.destino, rota.rota_texto].some((valor) =>
        normalizarTexto(valor).includes(termo)
      )
    )
  }, [relacao, filtro])

  const resumoPorArea = useMemo(() => {
    const contagem = new Map<string, number>()
    areas.forEach((area) => contagem.set(area.nome, 0))
    relacao.forEach(({ area }) => contagem.set(area, (contagem.get(area) ?? 0) + 1))
    return Array.from(contagem.entries())
  }, [areas, relacao])

  function exportarCsv() {
    const blob = new Blob([relacaoParaCsv(linhas)], { type: "text/csv;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `rotas-impactadas-areas-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="report-overlay" onClick={onClose}>
      <div className="report-panel" role="dialog" aria-label="Voos impactados por áreas manuais" onClick={(e) => e.stopPropagation()}>
        <div className="details-header">
          <div>
            <div className="details-title">Voos impactados por áreas manuais</div>
            <div className="details-subtitle">
              {areas.length} áreas · {relacao.length} impactos
            </div>
          </div>

          <button type="button" className="icon-btn" aria-label="Fechar" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="report-toolbar">
          <input
            className="input"
            placeholder="Filtrar por área, voo, aeródromo ou rota"
            value={filtro}
            onChange={(e) => setFiltro(e.target.value)}
          />
          <button className="btn btn-primary" onClick={exportarCsv} disabled={linhas.length === 0}>
            Exportar CSV
          </button>
        </div>

        <div className="report-summary">
          {resumoPorArea.map(([nome, total]) => (
            <span key={nome} className={`report-chip ${total === 0 ? "empty" : ""}`}>
              {nome}: <strong>{total}</strong>
            </span>
          ))}
        </div>

        <div className="report-table-wrap">
          {areas.length === 0 ? (
            <div className="report-empty">Nenhuma área manual ou KML adicionada.</div>
          ) : linhas.length === 0 ? (
            <div className="report-empty">Nenhuma rota impactada.</div>
          ) : (
            <table className="report-table">
              <thead>
                <tr>
                  <th>Área</th>
                  <th>Voo</th>
                  <th>Origem → Destino</th>
                  <th>EOBT</th>
                  <th>ETA</th>
                  <th>Rota</th>
                </tr>
              </thead>
              <tbody>
                {linhas.map(({ area, rota }, index) => (
                  <tr
                    key={`${area}|${rotaKey(rota)}|${index}`}
                    onClick={() => onSelecionarRota(rota)}
                    title="Ver rota no mapa"
                  >
                    <td>{area}</td>
                    <td><strong>{rota.ident}</strong></td>
                    <td>{rota.origem} → {rota.destino}</td>
                    <td>{formatHhmm(rota.eobt)}</td>
                    <td>{formatHhmm(rota.eta)}</td>
                    <td className="report-route-text">{rota.rota_texto}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  )
}
