/* eslint-disable */
import type { AreaNotamCsv, RotaAnalisada } from "../types"

export type Intervalo = [number, number]

export const SEMPRE: Intervalo = [-Infinity, Infinity]

export type Janela =
  | { tipo: "todas" }
  | { tipo: "dia"; dia: string }
  | { tipo: "instante"; dia: string; minuto: number }

const MIN = 60_000
const DIA = 24 * 60 * MIN
const MAX_DIAS = 400

export function inicioDoDia(dia: string): number {
  return Date.parse(`${dia}T00:00:00Z`)
}

export function intervaloDaJanela(janela: Janela): Intervalo {
  if (janela.tipo === "todas") return SEMPRE

  const inicio = inicioDoDia(janela.dia)
  if (janela.tipo === "dia") return [inicio, inicio + DIA]

  const instante = inicio + janela.minuto * MIN
  return [instante, instante]
}

export function sobrepoe(a: Intervalo, b: Intervalo): boolean {
  return a[0] <= b[1] && b[0] <= a[1]
}

export function intersecao(a: Intervalo, b: Intervalo): Intervalo | null {
  const inicio = Math.max(a[0], b[0])
  const fim = Math.min(a[1], b[1])
  return inicio <= fim ? [inicio, fim] : null
}

export function parseNotamDate(raw?: string | null): number | null {
  const value = String(raw ?? "").trim().toUpperCase()
  if (!value || value === "PERM" || value === "UFN") return null

  const digits = value.replace(/\s+/g, "").replace(/EST$/, "")

  if (/^\d{10}$/.test(digits)) {
    const ms = Date.UTC(
      2000 + Number(digits.slice(0, 2)),
      Number(digits.slice(2, 4)) - 1,
      Number(digits.slice(4, 6)),
      Number(digits.slice(6, 8)),
      Number(digits.slice(8, 10))
    )
    return Number.isNaN(ms) ? null : ms
  }

  const ms = Date.parse(value)
  return Number.isNaN(ms) ? null : ms
}

export function intervaloNotam(notam: Pick<AreaNotamCsv, "valid_from" | "valid_to">): Intervalo {
  return [parseNotamDate(notam.valid_from) ?? -Infinity, parseNotamDate(notam.valid_to) ?? Infinity]
}

function hhmmParaMin(value?: string | null): number | null {
  const text = String(value ?? "").trim()
  if (!/^\d{3,4}$/.test(text)) return null
  const padded = text.padStart(4, "0")
  return Number(padded.slice(0, 2)) * 60 + Number(padded.slice(2))
}

export type DadosHorario = Pick<RotaAnalisada, "eobt" | "eet" | "periodo" | "duracao_min">

export function duracaoMin(rota: DadosHorario): number {
  if (rota.duracao_min && rota.duracao_min > 0) return rota.duracao_min
  return hhmmParaMin(rota.eet) ?? 0
}

export function ocorrencias(rota: DadosHorario, janela: Intervalo): Intervalo[] {
  const eobt = hhmmParaMin(rota.eobt)
  const periodo = rota.periodo

  if (eobt === null || !periodo?.inicio || !periodo.fim || periodo.dias.length === 0) {
    return [janela]
  }

  const duracao = duracaoMin(rota) * MIN
  const dias = new Set(periodo.dias)

  let dia = inicioDoDia(periodo.inicio)
  let ultimo = inicioDoDia(periodo.fim)

  if (Number.isFinite(janela[0])) dia = Math.max(dia, Math.floor(janela[0] / DIA) * DIA - 2 * DIA)
  if (Number.isFinite(janela[1])) ultimo = Math.min(ultimo, janela[1])
  ultimo = Math.min(ultimo, dia + MAX_DIAS * DIA)

  const result: Intervalo[] = []

  for (; dia <= ultimo; dia += DIA) {
    const semana = new Date(dia).getUTCDay() || 7
    if (!dias.has(semana)) continue

    const ocorrencia: Intervalo = [dia + eobt * MIN, dia + eobt * MIN + duracao]
    if (sobrepoe(ocorrencia, janela)) result.push(ocorrencia)
  }

  return result
}

export function coberturaDoRpl(rotas: Pick<RotaAnalisada, "periodo">[]): { inicio: string; fim: string } | null {
  let inicio: string | null = null
  let fim: string | null = null

  for (const rota of rotas) {
    const p = rota.periodo
    if (!p?.inicio || !p.fim) continue
    if (!inicio || p.inicio < inicio) inicio = p.inicio
    if (!fim || p.fim > fim) fim = p.fim
  }

  return inicio && fim ? { inicio, fim } : null
}

export function hojeUtc(): string {
  return new Date().toISOString().slice(0, 10)
}
