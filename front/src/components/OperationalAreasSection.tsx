import { useState } from "react"
import { Trash2 } from "lucide-react"
import type { OperationalAreas } from "../hooks/useOperationalAreas"
import { EXEMPLO_COORDS } from "../app/constants"
import { SectionCard } from "./SectionCard"

export function OperationalAreasSection({ operationalAreas }: { operationalAreas: OperationalAreas }) {
  const [nome, setNome] = useState("")
  const [coords, setCoords] = useState("")
  const [observacao, setObservacao] = useState("")
  const { areas } = operationalAreas

  return (
    <SectionCard title={`Áreas operacionais (${areas.length})`}>
      <p className="hint">
        Áreas fixas da empresa. Ficam no mapa para toda a equipe e o planejador e a rota manual desviam delas.
      </p>

      <form
        onSubmit={async (e) => {
          e.preventDefault()
          if (await operationalAreas.adicionar(nome, coords, observacao)) {
            setNome("")
            setCoords("")
            setObservacao("")
          }
        }}
      >
        <label className="label" htmlFor="oper-nome">Nome</label>
        <input id="oper-nome" className="input" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={200} />

        <label className="label" htmlFor="oper-coords">Coordenadas (3 pontos ou mais)</label>
        <textarea
          id="oper-coords"
          className="textarea mono"
          value={coords}
          onChange={(e) => setCoords(e.target.value)}
          placeholder={EXEMPLO_COORDS}
          spellCheck={false}
        />

        <label className="label" htmlFor="oper-obs">Observação (opcional)</label>
        <input id="oper-obs" className="input" value={observacao} onChange={(e) => setObservacao(e.target.value)} maxLength={2000} />

        <div className="button-row">
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!nome.trim() || !coords.trim() || operationalAreas.salvando}
          >
            {operationalAreas.salvando ? "Salvando..." : "Adicionar área operacional"}
          </button>
        </div>
      </form>

      {operationalAreas.erro ? <div className="alert alert-error">{operationalAreas.erro}</div> : null}

      {areas.length === 0 ? (
        <div className="empty">Nenhuma área operacional cadastrada.</div>
      ) : (
        <ul className="area-list">
          {areas.map((area) => (
            <li key={area.id} className="area-row">
              <div className="area-row-main">
                <span>{area.nome}</span>
                <span className="area-row-meta">
                  {area.coords_latlon.length - 1} pontos{area.observacao ? ` · ${area.observacao}` : ""}
                </span>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label={`Remover ${area.nome}`}
                title="Remover"
                onClick={() => {
                  if (window.confirm(`Remover a área operacional "${area.nome}" para toda a equipe?`)) {
                    void operationalAreas.remover(area)
                  }
                }}
              >
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  )
}
