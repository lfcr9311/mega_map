import { useEffect, useRef, useState, type ReactNode } from "react"

const FOLGA = 6

export function VirtualList<T>(props: {
  items: T[]
  rowHeight: number
  className?: string
  itemKey: (item: T, index: number) => string
  renderRow: (item: T) => ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [altura, setAltura] = useState(0)

  useEffect(() => {
    const el = ref.current
    if (!el) return

    const observer = new ResizeObserver(() => setAltura(el.clientHeight))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const { items, rowHeight } = props
  const inicio = Math.max(0, Math.floor(scrollTop / rowHeight) - FOLGA)
  const fim = Math.min(items.length, Math.ceil((scrollTop + altura) / rowHeight) + FOLGA)

  return (
    <div ref={ref} className={props.className} onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}>
      <div style={{ height: items.length * rowHeight, position: "relative" }}>
        {items.slice(inicio, fim).map((item, offset) => {
          const index = inicio + offset
          return (
            <div
              key={props.itemKey(item, index)}
              style={{ position: "absolute", top: index * rowHeight, height: rowHeight, left: 0, right: 0 }}
            >
              {props.renderRow(item)}
            </div>
          )
        })}
      </div>
    </div>
  )
}
