import { useCallback, useState } from "react"
import type { RotaAnalisada } from "../types"
import type { AreaMapaSelecionada, AreaSelecionadaNaoNula } from "../app/types"
import { rotaKey } from "../app/keys"

export function useSelection() {
  const [rotaKeySelecionada, setRotaKeySelecionada] = useState<string | null>(null)
  const [area, setArea] = useState<AreaMapaSelecionada>(null)

  const selecionarRota = useCallback((rota: RotaAnalisada | null) => {
    const key = rota ? rotaKey(rota) : null
    setRotaKeySelecionada((atual) => (atual === key ? null : key))
  }, [])

  const selecionarArea = useCallback((proxima: AreaSelecionadaNaoNula) => {
    setRotaKeySelecionada(null)
    setArea((atual) =>
      atual && atual.tipo === proxima.tipo && atual.chave === proxima.chave ? null : proxima
    )
  }, [])

  const limparRota = useCallback(() => setRotaKeySelecionada(null), [])
  const limparArea = useCallback(() => setArea(null), [])

  const limpar = useCallback(() => {
    setRotaKeySelecionada(null)
    setArea(null)
  }, [])

  return { rotaKeySelecionada, area, selecionarRota, selecionarArea, limparRota, limparArea, limpar }
}

export type Selection = ReturnType<typeof useSelection>
