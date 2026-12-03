import { useEffect, useRef, useState } from "react"
import { Layers as LayersIcon, X } from "lucide-react"
import type { Layers } from "../hooks/useLayers"
import { BASE_MAPS, LAYER_GROUPS, type LayerDef } from "../map/layers"

function Amostra({ camada, cor }: { camada: LayerDef; cor: string }) {
  return <span className={`swatch swatch-${camada.forma}`} style={{ color: cor }} aria-hidden="true" />
}

export function LayersPanel({ layers }: { layers: Layers }) {
  const [aberto, setAberto] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!aberto) return

    function fecharComEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setAberto(false)
    }

    window.addEventListener("keydown", fecharComEsc)
    return () => window.removeEventListener("keydown", fecharComEsc)
  }, [aberto])

  return (
    <div className="layers" ref={ref}>
      <button
        type="button"
        className="map-btn"
        aria-expanded={aberto}
        aria-controls="layers-panel"
        onClick={() => setAberto((atual) => !atual)}
      >
        <LayersIcon size={16} />
        <span>Camadas</span>
      </button>

      {aberto && (
        <div id="layers-panel" className="layers-panel" role="dialog" aria-label="Camadas do mapa">
          <div className="layers-panel-header">
            <strong>Camadas e legenda</strong>
            <button type="button" className="icon-btn" aria-label="Fechar camadas" onClick={() => setAberto(false)}>
              <X size={16} />
            </button>
          </div>

          <div className="layers-panel-body">
            <div className="layers-group-title">Mapa base</div>
            <div className="segmented" role="radiogroup" aria-label="Mapa base">
              {BASE_MAPS.map((base) => (
                <button
                  key={base.id}
                  type="button"
                  role="radio"
                  aria-checked={layers.baseMap === base.id}
                  className={layers.baseMap === base.id ? "active" : ""}
                  onClick={() => layers.setBaseMap(base.id)}
                >
                  {base.rotulo}
                </button>
              ))}
            </div>

            {LAYER_GROUPS.map((grupo) => (
              <div key={grupo.titulo}>
                <div className="layers-group-title">{grupo.titulo}</div>

                {grupo.camadas.map((camada) => (
                  <div key={camada.id} className="layer-row">
                    <label>
                      <input
                        type="checkbox"
                        checked={layers.visiveis[camada.id]}
                        onChange={(e) => layers.alternar(camada.id, e.target.checked)}
                      />
                      {camada.cores.length === 1 && <Amostra camada={camada} cor={camada.cores[0].cor} />}
                      <span>{camada.rotulo}</span>
                      {camada.dica ? <span className="layer-hint">{camada.dica}</span> : null}
                    </label>

                    {camada.cores.length > 1 && (
                      <ul className="layer-legend">
                        {camada.cores.map((item) => (
                          <li key={item.cor}>
                            <Amostra camada={camada} cor={item.cor} />
                            {item.rotulo}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            ))}

            <button type="button" className="btn btn-ghost btn-small" onClick={layers.restaurar}>
              Restaurar padrão
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
