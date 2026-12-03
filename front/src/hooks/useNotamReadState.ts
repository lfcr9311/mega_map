import { useCallback, useEffect, useMemo, useState } from "react"
import { getNotamReadStates, setNotamReadState } from "../services/api"
import type { AreaNotamCsv } from "../types"
import { areaNotamKey } from "../app/keys"
import type { Avisar } from "./useToasts"

function chavesDeLeitura(sourceId: unknown, numero: unknown, fir: unknown): string[] {
  const src = String(sourceId ?? "").trim()
  const num = String(numero ?? "").trim().toUpperCase()
  const firNorm = String(fir ?? "").trim().toUpperCase()

  const chaves: string[] = []
  if (src) chaves.push(`SRC::${src}`)
  if (num) chaves.push(`ALT::${num}::${firNorm}`, `NUM::${num}`)
  return chaves
}

const chavesDoNotam = (notam: AreaNotamCsv) => [
  ...chavesDeLeitura(notam.source_id, notam.numero_notam || notam.nome, notam.fir_match),
  ...(notam.duplicatas ?? []).map((numero) => `NUM::${numero.trim().toUpperCase()}`)
]

export function useNotamReadState(notams: AreaNotamCsv[], avisar: Avisar) {
  const [salvos, setSalvos] = useState<Set<string>>(new Set())
  const [locais, setLocais] = useState<Map<string, boolean>>(new Map())
  const [salvando, setSalvando] = useState<Set<string>>(new Set())

  useEffect(() => {
    let ativo = true

    getNotamReadStates().then(
      (estados) => {
        if (!ativo) return

        const proximo = new Set<string>()
        for (const item of estados as Array<Record<string, unknown>>) {
          if (!item.lido) continue
          chavesDeLeitura(
            item.sourceId ?? item.source_id,
            item.numeroNotam ?? item.numero_notam,
            item.fir
          ).forEach((chave) => proximo.add(chave))
        }
        setSalvos(proximo)
      },
      (err) => console.error("Erro ao carregar estados de leitura dos NOTAMs", err)
    )

    return () => {
      ativo = false
    }
  }, [])

  const estaLido = useCallback((notam: AreaNotamCsv) => {
    const chaves = chavesDoNotam(notam)

    for (const chave of chaves) {
      const local = locais.get(chave)
      if (local !== undefined) return local
    }

    return chaves.some((chave) => salvos.has(chave)) || !!notam.lido
  }, [locais, salvos])

  const marcar = useCallback(async (notam: AreaNotamCsv, lido: boolean) => {
    const id = areaNotamKey(notam)
    const chaves = chavesDoNotam(notam)

    const aplicar = (valor: boolean | undefined) =>
      setLocais((atual) => {
        const proximo = new Map(atual)
        for (const chave of chaves) {
          if (valor === undefined) proximo.delete(chave)
          else proximo.set(chave, valor)
        }
        return proximo
      })

    const marcarSalvando = (ativo: boolean) =>
      setSalvando((atual) => {
        const proximo = new Set(atual)
        if (ativo) proximo.add(id)
        else proximo.delete(id)
        return proximo
      })

    aplicar(lido)
    marcarSalvando(true)

    try {
      await Promise.all([
        setNotamReadState({
          sourceId: notam.source_id,
          numeroNotam: notam.numero_notam || notam.nome || "",
          fir: notam.fir_match,
          lido
        }),
        ...(notam.duplicatas ?? []).map((numero) =>
          setNotamReadState({ sourceId: "", numeroNotam: numero, fir: notam.fir_match, lido })
        )
      ])
    } catch (err) {
      aplicar(undefined)
      avisar("erro", `Não foi possível salvar a leitura do NOTAM ${notam.numero_notam || notam.nome}.`)
      console.error("Erro ao salvar leitura do NOTAM", err)
    } finally {
      marcarSalvando(false)
    }
  }, [avisar])

  const notamsComLeitura = useMemo(() => {
    return notams.map((notam) => {
      const lido = estaLido(notam)
      return lido === !!notam.lido ? notam : { ...notam, lido }
    })
  }, [notams, estaLido])

  return { notams: notamsComLeitura, marcar, salvando }
}
