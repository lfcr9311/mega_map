import { useCallback, useMemo, useState } from "react"
import { defaultLayerVisibility, type BaseMapId, type LayerId, type LayerVisibility } from "../map/layers"
import { usePreference } from "./usePreference"

export function useLayers() {
  const [salvas, setSalvas] = usePreference<Partial<LayerVisibility>>("megamap.camadas", {})
  const [baseMap, setBaseMap] = usePreference<BaseMapId>("megamap.mapaBase", "escuro")

  const [tempo, setTempo] = useState(false)

  const visiveis = useMemo(() => ({ ...defaultLayerVisibility(), ...salvas, tempo }), [salvas, tempo])

  const alternar = useCallback((id: LayerId, valor: boolean) => {
    if (id === "tempo") {
      setTempo(valor)
      return
    }
    setSalvas((atual) => ({ ...atual, [id]: valor }))
  }, [setSalvas])

  const restaurar = useCallback(() => {
    setSalvas({})
    setTempo(false)
  }, [setSalvas])

  return { visiveis, alternar, restaurar, baseMap, setBaseMap }
}

export type Layers = ReturnType<typeof useLayers>
