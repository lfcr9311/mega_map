import { useCallback, useEffect, useRef } from "react"
import { getStatusRplAuto } from "../services/api"
import type { Avisar } from "./useToasts"

const INTERVALO_MS = 5 * 60_000

export function useRplAutoRefresh(recarregar: () => Promise<void> | void, avisar: Avisar) {
  const ultima = useRef<string | null | undefined>(undefined)

  useEffect(() => {
    let ativo = true
    const conferir = async () => {
      try {
        const status = await getStatusRplAuto()
        const em = status.ultima_importacao?.em ?? null
        if (!ativo) return
        if (ultima.current !== undefined && em && em !== ultima.current) {
          await recarregar()
          avisar("ok", `RPL atualizado: ${status.ultima_importacao!.arquivo} (${status.ultima_importacao!.voos} voos)`)
        }
        ultima.current = em
      } catch {
      }
    }
    void conferir()
    const timer = window.setInterval(() => void conferir(), INTERVALO_MS)
    return () => {
      ativo = false
      window.clearInterval(timer)
    }
  }, [recarregar, avisar])

  return useCallback(async () => {
    try {
      ultima.current = (await getStatusRplAuto()).ultima_importacao?.em ?? null
    } catch {
    }
  }, [])
}
