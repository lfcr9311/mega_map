import { useCallback, useEffect, useState } from "react"
import {
  apagarAreaOperacional,
  criarAreaOperacional,
  listarAreasOperacionais,
  parseCoordsInput
} from "../services/api"
import type { AreaOperacional } from "../types"

const ATUALIZAR_MS = 60_000

export function useOperationalAreas() {
  const [areas, setAreas] = useState<AreaOperacional[]>([])
  const [erro, setErro] = useState("")
  const [salvando, setSalvando] = useState(false)

  const recarregar = useCallback(async () => {
    try {
      setAreas(await listarAreasOperacionais())
    } catch (err) {
      console.error("Erro ao carregar áreas operacionais:", err)
    }
  }, [])

  useEffect(() => {
    void recarregar()
    const timer = window.setInterval(() => void recarregar(), ATUALIZAR_MS)
    return () => window.clearInterval(timer)
  }, [recarregar])

  const adicionar = useCallback(async (nome: string, coordsTexto: string, observacao: string) => {
    try {
      const coords = parseCoordsInput(coordsTexto)
      setSalvando(true)
      const criada = await criarAreaOperacional({ nome: nome.trim(), coords, observacao: observacao.trim() || undefined })
      setAreas((atual) => [...atual, criada].sort((a, b) => a.nome.localeCompare(b.nome)))
      setErro("")
      return true
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao adicionar área operacional")
      return false
    } finally {
      setSalvando(false)
    }
  }, [])

  const remover = useCallback(async (area: AreaOperacional) => {
    try {
      await apagarAreaOperacional(area.id)
      setAreas((atual) => atual.filter((a) => a.id !== area.id))
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao remover área operacional")
    }
  }, [])

  return { areas, erro, salvando, adicionar, remover }
}

export type OperationalAreas = ReturnType<typeof useOperationalAreas>
