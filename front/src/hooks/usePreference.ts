import { useCallback, useState } from "react"
import { gravarPreferencia, lerPreferencia } from "../utils/storage"

export function usePreference<T>(chave: string, padrao: T) {
  const [valor, setValor] = useState<T>(() => lerPreferencia(chave, padrao))

  const atualizar = useCallback((proximo: T | ((atual: T) => T)) => {
    setValor((atual) => {
      const resolvido = typeof proximo === "function" ? (proximo as (atual: T) => T)(atual) : proximo
      gravarPreferencia(chave, resolvido)
      return resolvido
    })
  }, [chave])

  return [valor, atualizar] as const
}
