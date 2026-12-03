import { useCallback, useEffect, useState } from "react"
import {
  apagarAreaManual,
  apagarTodasAreasManuais,
  criarAreasManuais,
  importKmlAreas,
  listarAreasManuais,
  parseCoordsInput
} from "../services/api"
import type { AreaTemporaria } from "../types"
import { nextAreaName } from "../app/constants"
import { areaManualKey } from "../app/keys"
import type { AreaMapaSelecionada } from "../app/types"

const ATUALIZAR_MS = 60_000

export function useManualTemporaryAreas(areaSelecionada: AreaMapaSelecionada, limparAreaSelecionada: () => void) {
  const [error, setError] = useState("")
  const [inputCoords, setInputCoords] = useState("")
  const [inputNome, setInputNome] = useState(nextAreaName(0))
  const [areasTemporarias, setAreasTemporarias] = useState<AreaTemporaria[]>([])
  const [salvando, setSalvando] = useState(false)

  const recarregar = useCallback(async () => {
    try {
      setAreasTemporarias(await listarAreasManuais())
    } catch (err) {
      console.error("Erro ao carregar áreas manuais:", err)
    }
  }, [])

  useEffect(() => {
    void recarregar()
    const timer = window.setInterval(() => void recarregar(), ATUALIZAR_MS)
    return () => window.clearInterval(timer)
  }, [recarregar])

  useEffect(() => {
    setInputNome(nextAreaName(areasTemporarias.length))
  }, [areasTemporarias.length])

  const adicionarAreaTemporaria = useCallback(async () => {
    try {
      const coords = parseCoordsInput(inputCoords)
      setSalvando(true)
      const criadas = await criarAreasManuais([
        { nome: inputNome.trim() || nextAreaName(areasTemporarias.length), coords, origem: "MANUAL" }
      ])
      setAreasTemporarias((atual) => [...atual, ...criadas])
      setInputCoords("")
      setError("")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao adicionar área")
    } finally {
      setSalvando(false)
    }
  }, [inputCoords, inputNome, areasTemporarias.length])

  const importarKml = useCallback(async (file: File) => {
    try {
      const importadas = await importKmlAreas(file)

      if (importadas.length === 0) {
        setError("Nenhum polígono encontrado no KML")
        return
      }

      const criadas = await criarAreasManuais(
        importadas.map((area) => ({ nome: area.nome, coords: area.coords_latlon, origem: "KML" as const }))
      )
      setAreasTemporarias((atual) => [...atual, ...criadas])
      setError("")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao importar KML")
    }
  }, [])

  const removerArea = useCallback(async (area: AreaTemporaria) => {
    const chave = areaManualKey(area)

    try {
      if (area.id) await apagarAreaManual(area.id)
      setAreasTemporarias((atual) => atual.filter((item) => areaManualKey(item) !== chave))
      if (areaSelecionada?.tipo === "MANUAL" && areaSelecionada.chave === chave) limparAreaSelecionada()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao remover área")
    }
  }, [areaSelecionada, limparAreaSelecionada])

  const limparAreasTemporarias = useCallback(async () => {
    try {
      await apagarTodasAreasManuais()
      setAreasTemporarias([])
      limparAreaSelecionada()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao remover as áreas")
    }
  }, [limparAreaSelecionada])

  return {
    error,
    salvando,
    inputCoords,
    setInputCoords,
    inputNome,
    setInputNome,
    areasTemporarias,
    adicionarAreaTemporaria,
    importarKml,
    removerArea,
    limparAreasTemporarias
  }
}

export type ManualAreas = ReturnType<typeof useManualTemporaryAreas>
