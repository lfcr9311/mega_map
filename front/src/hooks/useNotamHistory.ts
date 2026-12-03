import { useEffect, useMemo, useState } from "react"
import { getNotamHistory } from "../services/api"
import type { AreaNotamCsv } from "../types"
import type { Janela } from "../utils/time"
import { areaNotamKey } from "../app/keys"

const hojeUtc = () => new Date().toISOString().slice(0, 10)

export function useNotamHistory(janela: Janela, vigentes: AreaNotamCsv[]) {
  const dia = janela.tipo === "todas" ? null : janela.dia
  const passado = dia !== null && dia < hojeUtc()
  const [historico, setHistorico] = useState<AreaNotamCsv[]>([])

  useEffect(() => {
    if (!passado || !dia) {
      setHistorico([])
      return
    }
    let ativo = true
    getNotamHistory(dia)
      .then((lista) => ativo && setHistorico(lista))
      .catch(() => ativo && setHistorico([]))
    return () => {
      ativo = false
    }
  }, [dia, passado])

  return useMemo(() => {
    if (!historico.length) return vigentes
    const conhecidas = new Set(vigentes.map(areaNotamKey))
    return [...vigentes, ...historico.filter((n) => !conhecidas.has(areaNotamKey(n)))]
  }, [vigentes, historico])
}
