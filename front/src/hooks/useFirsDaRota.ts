import { useEffect, useState } from "react"
import { postFirsDaRota, type FirsDaRota } from "../services/api"
import type { LatLon } from "../types"

export function useFirsDaRota(coords: LatLon[] | null, horarioDecolagem?: string, velocidadeKt?: number) {
  const [dados, setDados] = useState<FirsDaRota | null>(null)
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState("")

  const chave = coords && coords.length >= 2 ? JSON.stringify(coords) : ""
  const horario = /^\d{4}$/.test(horarioDecolagem ?? "") ? horarioDecolagem : undefined
  const velocidade = velocidadeKt && velocidadeKt >= 50 && velocidadeKt <= 1200 ? velocidadeKt : undefined

  useEffect(() => {
    setErro("")
    if (!chave) {
      setDados(null)
      return
    }

    const controle = new AbortController()
    setCarregando(true)

    postFirsDaRota(
      { coords: JSON.parse(chave) as LatLon[], horario_decolagem: horario, velocidade_media_kt: velocidade },
      controle.signal
    )
      .then(setDados)
      .catch((err: unknown) => {
        if (controle.signal.aborted) return
        setDados(null)
        setErro(err instanceof Error ? err.message : "Erro ao buscar as FIRs da rota")
      })
      .finally(() => {
        if (!controle.signal.aborted) setCarregando(false)
      })

    return () => controle.abort()
  }, [chave, horario, velocidade])

  return { dados, carregando, erro }
}
