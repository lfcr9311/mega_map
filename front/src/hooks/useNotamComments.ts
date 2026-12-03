import { useCallback, useEffect, useMemo, useState } from "react"
import { apagarComentario, criarComentario, listarComentarios, type NotamComment } from "../services/api"
import type { Avisar } from "./useToasts"
import { usePreference } from "./usePreference"

const INTERVALO_MS = 60_000

export function useNotamComments(avisar: Avisar) {
  const [comentarios, setComentarios] = useState<NotamComment[]>([])
  const [autor, setAutor] = usePreference("megamap.autorComentario", "")
  const [salvando, setSalvando] = useState(false)

  const carregar = useCallback(async () => {
    try {
      setComentarios(await listarComentarios())
    } catch {
    }
  }, [])

  useEffect(() => {
    void carregar()
    const timer = window.setInterval(() => void carregar(), INTERVALO_MS)
    return () => window.clearInterval(timer)
  }, [carregar])

  const porNumero = useMemo(() => {
    const mapa = new Map<string, NotamComment[]>()
    for (const c of comentarios) {
      const lista = mapa.get(c.numero_notam) ?? []
      lista.push(c)
      mapa.set(c.numero_notam, lista)
    }
    return mapa
  }, [comentarios])

  const adicionar = useCallback(
    async (numero: string, texto: string) => {
      setSalvando(true)
      try {
        const novo = await criarComentario({ numero_notam: numero, autor, texto })
        setComentarios((atual) => [...atual, novo])
        return true
      } catch (err) {
        avisar("erro", err instanceof Error ? err.message : "Não foi possível salvar o comentário")
        return false
      } finally {
        setSalvando(false)
      }
    },
    [autor, avisar]
  )

  const remover = useCallback(
    async (id: string) => {
      try {
        await apagarComentario(id)
        setComentarios((atual) => atual.filter((c) => c.id !== id))
      } catch (err) {
        avisar("erro", err instanceof Error ? err.message : "Não foi possível apagar o comentário")
      }
    },
    [avisar]
  )

  return { porNumero, autor, setAutor, salvando, adicionar, remover }
}

export type NotamComments = ReturnType<typeof useNotamComments>
