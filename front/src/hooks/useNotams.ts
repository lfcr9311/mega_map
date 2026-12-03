import { useCallback, useEffect, useRef, useState } from "react"
import { getNotamAreas, PARTES_NOTAMS } from "../services/api"
import type { AreaNotamCsv } from "../types"
import { areaNotamKey } from "../app/keys"
import type { Avisar } from "./useToasts"

const INTERVALO_MS = 5 * 60_000

export function useNotams(avisar: Avisar) {
  const [notams, setNotams] = useState<AreaNotamCsv[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState("")
  const [atualizadoEm, setAtualizadoEm] = useState<Date | null>(null)
  const [novos, setNovos] = useState<Set<string>>(new Set())
  const conhecidos = useRef<Set<string> | null>(null)

  const atualizar = useCallback(async () => {
    setCarregando(true)
    const primeira = conhecidos.current === null
    const recebidas = new Map<number, AreaNotamCsv[]>()
    const juntar = () => [...recebidas.entries()].sort(([a], [b]) => a - b).flatMap(([, lista]) => lista)
    const falhas: string[] = []

    await Promise.all(
      PARTES_NOTAMS.map(async (parte, indice) => {
        try {
          recebidas.set(indice, await getNotamAreas(parte))
          if (primeira) {
            setNotams(juntar())
            setCarregando(false)
          }
        } catch (err) {
          falhas.push(err instanceof Error ? err.message : `parte ${indice + 1}`)
        }
      })
    )

    const lista = juntar()
    const chaves = lista.map(areaNotamKey)

    if (!primeira && falhas.length === 0) {
      const chegaram = chaves.filter((chave) => !conhecidos.current!.has(chave))

      if (chegaram.length > 0) {
        setNovos((atual) => new Set([...atual, ...chegaram]))
        avisar("ok", chegaram.length === 1 ? "1 NOTAM novo" : `${chegaram.length} NOTAMs novos`)
      }
    }

    if (primeira || falhas.length === 0) {
      conhecidos.current = new Set(chaves)
      setNotams(lista)
      setAtualizadoEm(new Date())
    }
    setErro(falhas.length === PARTES_NOTAMS.length ? falhas[0] : "")
    setCarregando(false)
  }, [avisar])

  useEffect(() => {
    void atualizar()
    const timer = window.setInterval(() => void atualizar(), INTERVALO_MS)
    return () => window.clearInterval(timer)
  }, [atualizar])

  const marcarVisto = useCallback((chave: string) => {
    setNovos((atual) => {
      if (!atual.has(chave)) return atual
      const proximo = new Set(atual)
      proximo.delete(chave)
      return proximo
    })
  }, [])

  return { notams, carregando, erro, atualizadoEm, novos, marcarVisto, atualizar }
}
