import { useCallback, useState } from "react"
import { postManualRoute, type ManualRouteResponse } from "../services/api"

export type ManualRouteInput = {
  origem: string
  destino: string
  rota: string
  horario_decolagem?: string
  velocidade_media_kt?: number
  desviar?: boolean
  desviar_de?: ("NOTAM" | "MANUAL")[]
  avoid_notam_ids?: string[]
  pista_saida?: string | null
  pista_chegada?: string | null
  sid?: string | null
  star?: string | null
}

export function useManualRoute(navSource: string | null) {
  const [rota, setRota] = useState<ManualRouteResponse | null>(null)
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState("")

  const gerar = useCallback(async (input: ManualRouteInput) => {
    setCarregando(true)
    setErro("")

    try {
      setRota(await postManualRoute({ ...input, source: navSource }))
      return true
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao gerar rota manual")
      return false
    } finally {
      setCarregando(false)
    }
  }, [navSource])

  const limpar = useCallback(() => {
    setRota(null)
    setErro("")
  }, [])

  return { rota, carregando, erro, gerar, limpar }
}

export type ManualRoute = ReturnType<typeof useManualRoute>
