import { useCallback, useEffect, useState } from "react"
import { getBootstrap } from "../services/api"
import type { BootstrapResponse } from "../types"

export function useBootstrapData(navSource: string | null) {
  const [data, setData] = useState<BootstrapResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  const carregar = useCallback(async () => {
    if (navSource === null) return

    try {
      setLoading(true)
      setError("")
      const bootstrap = await getBootstrap(navSource)
      setData(bootstrap)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar")
    } finally {
      setLoading(false)
    }
  }, [navSource])

  useEffect(() => {
    void carregar()
  }, [carregar])

  return {
    data,
    loading,
    error,
    setError,
    carregar
  }
}