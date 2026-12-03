import type { AreaFixa, AreaNotamCsv, CruzamentoSemImpactoRota } from "../types"
import { limitesFt } from "./notam"

export function formatarAltitude(ft: number): string {
  if (!Number.isFinite(ft)) return "sem limite"
  if (ft <= 0) return "solo"
  if (ft >= 10_000) return `FL${String(Math.round(ft / 100)).padStart(3, "0")}`
  return `${Math.round(ft).toLocaleString("pt-BR")} ft`
}

function formatarDataNotam(raw?: string | null): string {
  const v = String(raw ?? "").trim().toUpperCase()
  if (!v || v === "PERM" || v === "UFN") return "sem data de fim"
  const m = v.match(/^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/)
  return m ? `${m[3]}/${m[2]} ${m[4]}:${m[5]}Z` : v
}

const ROTULO: Record<string, string> = {
  altitude: "Fora da altitude",
  validade: "Fora da validade",
  horario: "Fora do horário",
  permanente: "Área permanente"
}

export function rotuloMotivo(c: CruzamentoSemImpactoRota): string {
  return c.motivos.map((m) => ROTULO[m]).join(" e ")
}

export function detalheMotivo(c: CruzamentoSemImpactoRota): string {
  const partes: string[] = []
  const area = c.area as AreaNotamCsv & AreaFixa
  const [baixo, alto] = limitesFt(area.f, area.g)

  if (c.motivos.includes("permanente")) {
    const de = baixo <= 0 ? "do solo" : `de ${formatarAltitude(baixo)}`
    const ate = Number.isFinite(alto) ? `a ${formatarAltitude(alto)}` : "sem limite superior"
    return `área do AIP (${de} ${ate}); só NOTAM temporário conta como impacto`
  }

  if (c.motivos.includes("altitude")) {
    const voo =
      c.faixa[0] === c.faixa[1]
        ? `voo a ${formatarAltitude(c.faixa[0])}`
        : `voo entre ${formatarAltitude(c.faixa[0])} e ${formatarAltitude(c.faixa[1])}`
    const de = baixo <= 0 ? "do solo" : `de ${formatarAltitude(baixo)}`
    const ate = Number.isFinite(alto) ? `a ${formatarAltitude(alto)}` : "sem limite superior"
    partes.push(`área ${de} ${ate}, ${voo}`)
  }

  if (c.motivos.includes("validade")) {
    partes.push(`NOTAM vale de ${formatarDataNotam(area.valid_from)} a ${formatarDataNotam(area.valid_to)}, fora dos dias do voo`)
  }

  if (c.motivos.includes("horario")) {
    partes.push(`área inativa quando o voo passa${area.d ? ` (${area.d})` : ""}`)
  }

  return partes.join("; ")
}
