import { useCallback, useRef, useState } from "react"

export type Toast = { id: number; tipo: "ok" | "erro"; texto: string }

const DURACAO_MS = 6000

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([])
  const proximoId = useRef(1)

  const fechar = useCallback((id: number) => {
    setToasts((atual) => atual.filter((toast) => toast.id !== id))
  }, [])

  const avisar = useCallback((tipo: Toast["tipo"], texto: string) => {
    const id = proximoId.current++
    setToasts((atual) => [...atual, { id, tipo, texto }])
    window.setTimeout(() => fechar(id), DURACAO_MS)
  }, [fechar])

  return { toasts, avisar, fechar }
}

export type Avisar = ReturnType<typeof useToasts>["avisar"]
