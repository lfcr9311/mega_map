import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from "react"
import { FeatureGroup } from "react-leaflet"
import type L from "leaflet"

type Registry = {
  register: (group: L.FeatureGroup, order: number) => () => void
  restack: () => void
}

const StackContext = createContext<Registry | null>(null)

export function StackProvider(props: { children: ReactNode }) {
  const groups = useRef(new Map<L.FeatureGroup, number>())
  const frame = useRef<number | null>(null)

  const restack = useCallback(() => {
    if (frame.current !== null) return

    frame.current = requestAnimationFrame(() => {
      frame.current = null
      const ordered = [...groups.current.entries()].sort((a, b) => a[1] - b[1])
      for (const [group] of ordered) group.bringToFront()
    })
  }, [])

  const register = useCallback((group: L.FeatureGroup, order: number) => {
    groups.current.set(group, order)
    group.on("layeradd", restack)
    restack()

    return () => {
      group.off("layeradd", restack)
      groups.current.delete(group)
    }
  }, [restack])

  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current)
  }, [])

  const value = useMemo(() => ({ register, restack }), [register, restack])

  return <StackContext.Provider value={value}>{props.children}</StackContext.Provider>
}

export function StackedGroup(props: { order: number; children: ReactNode }) {
  const registry = useContext(StackContext)
  const ref = useRef<L.FeatureGroup | null>(null)

  useEffect(() => {
    if (!registry || !ref.current) return
    return registry.register(ref.current, props.order)
  }, [registry, props.order])

  return <FeatureGroup ref={ref}>{props.children}</FeatureGroup>
}
