import type { ReactNode } from "react"
import { AlarmClock, BellRing, PanelLeftClose, Plane, Route, Shapes } from "lucide-react"
import type { NavSource } from "../services/plannerApi"

export type TabId = "proximas" | "planejar" | "voos" | "areas" | "notams"

const TABS: { id: TabId; rotulo: string; icone: typeof Route }[] = [
  { id: "proximas", rotulo: "Próximas", icone: AlarmClock },
  { id: "planejar", rotulo: "Planejar", icone: Route },
  { id: "voos", rotulo: "Voos", icone: Plane },
  { id: "areas", rotulo: "Áreas", icone: Shapes },
  { id: "notams", rotulo: "NOTAMs", icone: BellRing }
]

type Props = {
  aba: TabId
  onAbaChange: (aba: TabId) => void
  onFechar: () => void
  navSources: NavSource[]
  navSource: string | null
  onNavSourceChange: (source: string) => void
  contadores: Partial<Record<TabId, number>>
  paineis: Record<TabId, ReactNode>
}

function NavSourcePicker(props: Pick<Props, "navSources" | "navSource" | "onNavSourceChange">) {
  const atual = props.navSources.find((source) => source.id === props.navSource)

  return (
    <div className="source-picker">
      <label htmlFor="nav-source">Fonte de navegação</label>
      <select
        id="nav-source"
        className="select"
        value={props.navSource ?? ""}
        disabled={!props.navSources.length}
        onChange={(e) => props.onNavSourceChange(e.target.value)}
      >
        {props.navSources.map((source) => (
          <option key={source.id} value={source.id} disabled={!source.available}>
            {source.label}{source.available ? "" : " (não compilada)"}
          </option>
        ))}
      </select>

      <div className="hint">
        {atual
          ? `${atual.description}. Ciclo ${atual.cycle ?? "-"}. Vale para o planejador, a rota manual e as rotas RPL.`
          : "Nenhuma fonte de navegação disponível na API."}
      </div>
    </div>
  )
}

export function Sidebar(props: Props) {
  return (
    <aside className="sidebar">
      <header className="sidebar-header">
        <div>
          <h1 className="app-title">Mega Map</h1>
          <p className="app-subtitle">NOTAMs, áreas e rotas</p>
        </div>

        <button type="button" className="icon-btn" aria-label="Recolher painel" title="Recolher painel" onClick={props.onFechar}>
          <PanelLeftClose size={18} />
        </button>
      </header>

      <NavSourcePicker
        navSources={props.navSources}
        navSource={props.navSource}
        onNavSourceChange={props.onNavSourceChange}
      />

      <div className="tabs" role="tablist" aria-label="Seções">
        {TABS.map(({ id, rotulo, icone: Icone }) => {
          const total = props.contadores[id]

          return (
            <button
              key={id}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-selected={props.aba === id}
              aria-controls={`painel-${id}`}
              className={`tab ${props.aba === id ? "active" : ""}`}
              onClick={() => props.onAbaChange(id)}
            >
              <Icone size={16} />
              <span>{rotulo}</span>
              {total ? <span className="tab-count">{total.toLocaleString("pt-BR")}</span> : null}
            </button>
          )
        })}
      </div>

      {/* os paineis ficam montados para nao perder o que foi digitado ao trocar de aba */}
      {TABS.map(({ id }) => (
        <div
          key={id}
          role="tabpanel"
          id={`painel-${id}`}
          aria-labelledby={`tab-${id}`}
          className="tab-panel"
          hidden={props.aba !== id}
        >
          {props.paineis[id]}
        </div>
      ))}
    </aside>
  )
}
