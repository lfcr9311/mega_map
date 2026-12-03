import { useEffect, useState } from "react"
import { getSpecialAreas, type SpecialArea } from "../services/specialAreasApi"
import type { AreaFixa } from "../types"

const AREA_TYPE = { D: "DANGER", P: "PROHIBITED", R: "RESTRICTED" } as const

function limite(valor: string, unidade: string) {
  return [valor, unidade].map((parte) => String(parte ?? "").trim()).filter(Boolean).join(" ")
}

function paraAreaFixa(area: SpecialArea): AreaFixa {
  return {
    nome: [area.ident, area.name].filter(Boolean).join(" ") || area.id,
    area_type: AREA_TYPE[area.type] ?? area.type,
    fir_match: "",
    coords_latlon: [area.coords_latlon],
    f: limite(area.lowerLimit, area.lowerUnit),
    g: limite(area.upperLimit, area.upperUnit),
    tipo_eac: area.type
  }
}

export function usePermanentAreas() {
  const [areas, setAreas] = useState<AreaFixa[]>([])
  const [indisponivel, setIndisponivel] = useState(false)

  useEffect(() => {
    let montado = true

    getSpecialAreas().then(
      (lista) => {
        if (montado) setAreas(Array.isArray(lista) ? lista.map(paraAreaFixa) : [])
      },
      (err) => {
        console.error("Erro ao carregar áreas permanentes:", err)
        if (montado) setIndisponivel(true)
      }
    )

    return () => {
      montado = false
    }
  }, [])

  return { areas, indisponivel }
}
