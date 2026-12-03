import { useMemo, useState } from "react"
import { Polyline, Tooltip } from "react-leaflet"
import type { AeroviaLinha } from "../types"
import { normalizeLine } from "../utils/normalizers"
import { COR_AEROVIA_HOVER } from "./colors"
import { STACK } from "./layers"
import { StackedGroup } from "./StackedGroup"

export function AirwaysLayer({ aerovias, cor }: { aerovias: AeroviaLinha[]; cor: string }) {
  const [hover, setHover] = useState<number | null>(null)

  const linhas = useMemo(() => {
    return aerovias
      .map((aerovia) => ({ ...aerovia, coords_latlon: normalizeLine(aerovia.coords_latlon) }))
      .filter((aerovia) => aerovia.coords_latlon.length >= 2)
  }, [aerovias])

  return (
    <StackedGroup order={STACK.aerovias}>
      {linhas.map((aerovia, index) => (
        <Polyline
          key={`${aerovia.nome}-${index}`}
          positions={aerovia.coords_latlon}
          pathOptions={{
            color: hover === index ? COR_AEROVIA_HOVER : cor,
            weight: hover === index ? 3 : 1.2,
            opacity: 0.8
          }}
          eventHandlers={{
            mouseover: () => setHover(index),
            mouseout: () => setHover(null)
          }}
        >
          <Tooltip sticky>{aerovia.nome}</Tooltip>
        </Polyline>
      ))}
    </StackedGroup>
  )
}
