/* eslint-disable */
import type { AreaNotamCsv, LatLon } from "../types"
import { intervaloNotam, type Intervalo } from "./time"

const MIN = 60_000
const DIA = 24 * 60 * MIN
const MAX_DIAS = 400

const MESES: Record<string, number> = {
  JAN: 0, FEB: 1, FEV: 1, MAR: 2, APR: 3, ABR: 3, MAY: 4, MAI: 4, JUN: 5, JUL: 6,
  AUG: 7, AGO: 7, SEP: 8, SET: 8, OCT: 9, OUT: 9, NOV: 10, DEC: 11, DEZ: 11
}

const SEMANA: Record<string, number> = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 }

type Token =
  | { t: "mes"; v: number }
  | { t: "semana"; v: number }
  | { t: "dia"; v: number }
  | { t: "hora"; v: number }
  | { t: "sol"; v: "SR" | "SS" }
  | { t: "h24" }
  | { t: "diario" }
  | { t: "traco" }

function tokenizar(texto: string): Token[] | null {
  const partes = texto
    .toUpperCase()
    .replace(/,/g, " ")
    .replace(/\s*-\s*/g, " - ")
    .split(/\s+/)
    .filter(Boolean)

  const tokens: Token[] = []

  for (const p of partes) {
    if (p === "-") tokens.push({ t: "traco" })
    else if (p in MESES) tokens.push({ t: "mes", v: MESES[p] })
    else if (p in SEMANA) tokens.push({ t: "semana", v: SEMANA[p] })
    else if (p === "DAILY" || p === "DLY") tokens.push({ t: "diario" })
    else if (p === "EVERY") continue
    else if (p === "H24") tokens.push({ t: "h24" })
    else if (p === "SR" || p === "SS") tokens.push({ t: "sol", v: p })
    else if (/^\d{4}$/.test(p)) {
      const h = Number(p.slice(0, 2))
      const m = Number(p.slice(2))
      if (h > 24 || m > 59) return null
      tokens.push({ t: "hora", v: h * 60 + m })
    } else if (/^\d{1,2}$/.test(p) && Number(p) >= 1 && Number(p) <= 31) tokens.push({ t: "dia", v: Number(p) })
    else return null
  }

  return tokens
}

export function solMinutos(diaMs: number, [lat, lon]: LatLon, evento: "SR" | "SS"): number {
  const data = new Date(diaMs)
  const inicioAno = Date.UTC(data.getUTCFullYear(), 0, 0)
  const n = Math.floor((diaMs - inicioAno) / DIA)
  const rad = Math.PI / 180

  const gama = ((2 * Math.PI) / 365) * (n - 1)
  const eqTempo =
    229.18 *
    (0.000075 + 0.001868 * Math.cos(gama) - 0.032077 * Math.sin(gama) -
      0.014615 * Math.cos(2 * gama) - 0.040849 * Math.sin(2 * gama))
  const decl =
    0.006918 - 0.399912 * Math.cos(gama) + 0.070257 * Math.sin(gama) -
    0.006758 * Math.cos(2 * gama) + 0.000907 * Math.sin(2 * gama) -
    0.002697 * Math.cos(3 * gama) + 0.00148 * Math.sin(3 * gama)

  const cosHa =
    Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(decl)) - Math.tan(lat * rad) * Math.tan(decl)
  if (cosHa < -1 || cosHa > 1) return evento === "SR" ? 0 : 24 * 60

  const ha = Math.acos(cosHa) / rad
  const minutos = 720 - 4 * (lon + (evento === "SR" ? ha : -ha)) - eqTempo
  return ((minutos % 1440) + 1440) % 1440
}

type Ponta = { t: "hora"; v: number } | { t: "sol"; v: "SR" | "SS" }
type FaixaHoraria = { inicio: Ponta; fim: Ponta }

const H24: FaixaHoraria = { inicio: { t: "hora", v: 0 }, fim: { t: "hora", v: 24 * 60 } }

function minutosDaPonta(ponta: Ponta, dia: number, posicao: LatLon) {
  return ponta.t === "hora" ? ponta.v : solMinutos(dia, posicao, ponta.v)
}

class Calendario {
  ano: number
  mes: number
  ultimoDia = 0

  constructor(referencia: number) {
    const data = new Date(referencia)
    this.ano = data.getUTCFullYear()
    this.mes = data.getUTCMonth()
  }

  trocarMes(mes: number) {
    if (mes < this.mes) this.ano += 1
    this.mes = mes
    this.ultimoDia = 0
  }

  dia(d: number): number {
    if (d < this.ultimoDia) {
      this.mes += 1
      if (this.mes > 11) {
        this.mes = 0
        this.ano += 1
      }
    }
    this.ultimoDia = d
    return Date.UTC(this.ano, this.mes, d)
  }
}

type Grupo = {
  dias: number[]
  semana: Set<number>
  semanaFiltra: boolean
  diario: boolean
  faixas: FaixaHoraria[]
}

const novoGrupo = (): Grupo => ({ dias: [], semana: new Set(), semanaFiltra: false, diario: false, faixas: [] })

export function intervalosDeAtividade(
  d: string | null | undefined,
  validade: Intervalo,
  posicao: LatLon,
  agora = Date.now()
): Intervalo[] | null {
  const texto = String(d ?? "").trim()
  if (!texto) return [validade]

  const tokens = tokenizar(texto)
  if (!tokens || tokens.length === 0) return null

  const inicioValidade = Number.isFinite(validade[0]) ? validade[0] : agora - 30 * DIA
  const primeiroDia = Math.floor(inicioValidade / DIA) * DIA
  const ultimoDia = Math.min(
    Number.isFinite(validade[1]) ? Math.floor(validade[1] / DIA) * DIA : Infinity,
    primeiroDia + MAX_DIAS * DIA
  )
  const diasDaValidade: number[] = []
  for (let dia = primeiroDia; dia <= ultimoDia; dia += DIA) diasDaValidade.push(dia)

  const cal = new Calendario(inicioValidade)
  const result: Intervalo[] = []
  let grupo = novoGrupo()
  let i = 0

  const proximo = (k = 0) => tokens[i + k]

  const fecharGrupo = () => {
    if (!grupo.dias.length && !grupo.semana.size && !grupo.diario && !grupo.faixas.length) return

    const faixas = grupo.faixas.length ? grupo.faixas : [H24]
    let dias: number[]

    if (grupo.dias.length && grupo.semana.size) {
      dias = grupo.semanaFiltra
        ? grupo.dias.filter((dia) => grupo.semana.has(new Date(dia).getUTCDay()))
        : [...new Set([...grupo.dias, ...diasDaValidade.filter((dia) => grupo.semana.has(new Date(dia).getUTCDay()))])]
    } else if (grupo.dias.length) {
      dias = grupo.dias
    } else if (grupo.semana.size) {
      dias = diasDaValidade.filter((dia) => grupo.semana.has(new Date(dia).getUTCDay()))
    } else {
      dias = diasDaValidade
    }

    for (const dia of dias) {
      for (const faixa of faixas) {
        const inicio = dia + minutosDaPonta(faixa.inicio, dia, posicao) * MIN
        let fim = dia + minutosDaPonta(faixa.fim, dia, posicao) * MIN
        if (fim <= inicio) fim += DIA
        result.push([inicio, fim])
      }
    }

    grupo = novoGrupo()
  }

  while (i < tokens.length) {
    const tk = proximo()

    if (tk.t === "mes" || tk.t === "dia" || tk.t === "semana" || tk.t === "diario") {
      if (grupo.faixas.length) fecharGrupo()

      if (tk.t === "diario") {
        grupo.diario = true
        i += 1
        continue
      }

      if (tk.t === "mes") {
        cal.trocarMes(tk.v)
        i += 1
        continue
      }

      if (tk.t === "semana") {
        const de = tk.v
        let ate = de
        if (proximo(1)?.t === "traco" && proximo(2)?.t === "semana") {
          ate = (proximo(2) as { v: number }).v
          i += 3
        } else {
          i += 1
        }
        for (let s = de; ; s = (s + 1) % 7) {
          grupo.semana.add(s)
          if (s === ate) break
        }
        if (grupo.dias.length) grupo.semanaFiltra = true
        continue
      }

      const inicio = cal.dia(tk.v)
      const t1 = proximo(1)
      const t2 = proximo(2)
      const t3 = proximo(3)

      const faixaMesmoMes = t1?.t === "traco" && t2?.t === "dia"
      const faixaOutroMes = t1?.t === "traco" && t2?.t === "mes" && t3?.t === "dia"

      if (faixaMesmoMes || faixaOutroMes) {
        if (faixaOutroMes) cal.trocarMes((t2 as { v: number }).v)
        const fim = cal.dia(((faixaOutroMes ? t3 : t2) as { v: number }).v)
        for (let dia = inicio; dia <= fim; dia += DIA) grupo.dias.push(dia)
        i += faixaOutroMes ? 4 : 3
      } else {
        grupo.dias.push(inicio)
        i += 1
      }
      continue
    }

    if (tk.t === "h24") {
      grupo.faixas.push(H24)
      i += 1
      continue
    }

    if (tk.t === "hora" || tk.t === "sol") {
      const inicio: Ponta = tk
      if (proximo(1)?.t !== "traco") return null

      const a = proximo(2)
      const b = proximo(3)
      const c = proximo(4)

      const continuoMesmoMes = a?.t === "dia" && b?.t === "hora"
      const continuoOutroMes = a?.t === "mes" && b?.t === "dia" && c?.t === "hora"

      if (continuoMesmoMes || continuoOutroMes) {
        if (grupo.dias.length !== 1 || inicio.t !== "hora") return null
        const diaInicio = grupo.dias[0]
        if (continuoOutroMes) cal.trocarMes((a as { v: number }).v)
        const diaFim = cal.dia(continuoOutroMes ? (b as { v: number }).v : (a as { v: number }).v)
        const horaFim = (continuoOutroMes ? c : b) as { v: number }
        result.push([diaInicio + inicio.v * MIN, diaFim + horaFim.v * MIN])
        grupo = novoGrupo()
        i += continuoOutroMes ? 5 : 4
        continue
      }

      if (a?.t !== "hora" && a?.t !== "sol") return null
      grupo.faixas.push({ inicio, fim: a })
      i += 3
      continue
    }

    return null
  }

  fecharGrupo()

  return result
    .map(([inicio, fim]): Intervalo => [Math.max(inicio, validade[0]), Math.min(fim, validade[1])])
    .filter(([inicio, fim]) => inicio < fim)
}

export function atividadeDoNotam(notam: AreaNotamCsv): Intervalo[] {
  const validade = intervaloNotam(notam)
  const posicao = notam.center ?? notam.coords_latlon[0]
  if (!posicao) return [validade]
  return intervalosDeAtividade(notam.d, validade, posicao) ?? [validade]
}
