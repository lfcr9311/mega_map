import { useState } from "react"
import { Trash2, Upload } from "lucide-react"
import type { ManualAreas } from "../hooks/useManualTemporaryAreas"
import type { AreaMapaSelecionada, AreaSelecionadaNaoNula } from "../app/types"
import { EXEMPLO_COORDS } from "../app/constants"
import { areaManualKey } from "../app/keys"
import { SectionCard } from "./SectionCard"

type Props = {
  manualAreas: ManualAreas
  areaSelecionada: AreaMapaSelecionada
  onSelecionarArea: (area: AreaSelecionadaNaoNula) => void
  onAbrirRelatorio: () => void
}

export function AreasTab({ manualAreas, areaSelecionada, onSelecionarArea, onAbrirRelatorio }: Props) {
  const [importandoKml, setImportandoKml] = useState(false)
  const areas = manualAreas.areasTemporarias

  async function importarKml(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return

    setImportandoKml(true)
    try {
      await manualAreas.importarKml(file)
    } finally {
      setImportandoKml(false)
    }
  }

  function limparTodas() {
    if (window.confirm(`Remover as ${areas.length} áreas manuais? Elas somem para toda a equipe.`)) {
      void manualAreas.limparAreasTemporarias()
    }
  }

  return (
    <>
      <SectionCard title="Nova área">
        <p className="hint">Desenhe uma área por coordenadas ou importe um KML para ver quais voos ela afeta. As áreas ficam salvas, a equipe toda vê e o planejador e a rota manual desviam delas.</p>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            void manualAreas.adicionarAreaTemporaria()
          }}
        >
          <label className="label" htmlFor="area-nome">Nome</label>
          <input
            id="area-nome"
            className="input"
            value={manualAreas.inputNome}
            onChange={(e) => manualAreas.setInputNome(e.target.value)}
          />

          <label className="label" htmlFor="area-coords">Coordenadas (3 pontos ou mais)</label>
          <textarea
            id="area-coords"
            className="textarea mono"
            value={manualAreas.inputCoords}
            onChange={(e) => manualAreas.setInputCoords(e.target.value)}
            placeholder={EXEMPLO_COORDS}
            spellCheck={false}
          />

          <div className="button-row">
            <button type="submit" className="btn btn-primary" disabled={!manualAreas.inputCoords.trim() || manualAreas.salvando}>
              {manualAreas.salvando ? "Salvando..." : "Adicionar área"}
            </button>

            <label className={`btn btn-secondary btn-file ${importandoKml ? "disabled" : ""}`}>
              <Upload size={15} />
              {importandoKml ? "Importando..." : "Importar KML"}
              <input
                type="file"
                accept=".kml,application/vnd.google-earth.kml+xml"
                onChange={(e) => void importarKml(e)}
                disabled={importandoKml}
              />
            </label>
          </div>
        </form>

        {manualAreas.error ? <div className="alert alert-error">{manualAreas.error}</div> : null}
      </SectionCard>

      <SectionCard title={`Áreas manuais (${areas.filter((area) => area.ativa !== false).length}/${areas.length} ativas)`}>
        {areas.length === 0 ? (
          <div className="empty">Nenhuma área manual ainda.</div>
        ) : (
          <>
            <ul className="area-list">
              {areas.map((area) => {
                const chave = areaManualKey(area)
                const ativa = areaSelecionada?.tipo === "MANUAL" && areaSelecionada.chave === chave
                const ligada = area.ativa !== false

                return (
                  <li key={chave} className={`area-row ${ativa ? "active" : ""} ${ligada ? "" : "area-row-off"}`}>
                    <input
                      type="checkbox"
                      className="area-toggle"
                      checked={ligada}
                      disabled={!area.id}
                      aria-label={`${ligada ? "Desativar" : "Ativar"} ${area.nome}`}
                      title={ligada ? "Ativa: as rotas desviam e conta impacto" : "Desativada: ignorada nas rotas e no impacto"}
                      onChange={() => void manualAreas.alternarAtiva(area)}
                    />
                    <button
                      type="button"
                      className="area-row-main"
                      aria-pressed={ativa}
                      onClick={() => onSelecionarArea({ tipo: "MANUAL", chave, nome: area.nome })}
                    >
                      <span>{area.nome}</span>
                      <span className="area-row-meta">{area.coords_latlon.length} pontos</span>
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Remover ${area.nome}`}
                      title="Remover"
                      onClick={() => {
                        if (window.confirm(`Remover "${area.nome}" para toda a equipe?`)) void manualAreas.removerArea(area)
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </li>
                )
              })}
            </ul>

            <div className="button-row">
              <button type="button" className="btn btn-secondary" onClick={onAbrirRelatorio}>
                Relatório de voos impactados
              </button>
              <button type="button" className="btn btn-ghost btn-danger-text" onClick={limparTodas}>
                Remover todas
              </button>
            </div>
          </>
        )}
      </SectionCard>
    </>
  )
}
