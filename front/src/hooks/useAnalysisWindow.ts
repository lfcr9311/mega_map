import { useEffect, useMemo, useState } from "react"
import type { RotaAnalisada } from "../types"
import { coberturaDoRpl, hojeUtc, type Janela } from "../utils/time"

export function useAnalysisWindow(rotas: RotaAnalisada[], inicial: Janela | null) {
  const cobertura = useMemo(() => coberturaDoRpl(rotas), [rotas])
  const [janela, setJanela] = useState<Janela | null>(inicial)

  useEffect(() => {
    if (janela || rotas.length === 0) return

    const hoje = hojeUtc()
    const cobreHoje = cobertura && cobertura.inicio <= hoje && hoje <= cobertura.fim
    setJanela(cobreHoje ? { tipo: "dia", dia: hoje } : { tipo: "todas" })
  }, [janela, rotas.length, cobertura])

  return { janela: janela ?? { tipo: "todas" as const }, setJanela, cobertura }
}
