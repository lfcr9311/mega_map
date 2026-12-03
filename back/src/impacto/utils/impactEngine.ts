/* eslint-disable */
import type { LatLon, RotaPeriodo } from "../types"
import {
  boundsFromCoords,
  distanceMeters,
  lineIntersectsCircle,
  lineIntersectsPolygon,
  pointInPolygon,
  segmentDistanceToPointMeters,
  type Bounds
} from "./geometry"
import { duracaoMin, intersecao, ocorrencias, sobrepoe, type Intervalo } from "./time"

export const FT_POR_NM = 300
const NM = 1852

export type GeometriaArea =
  | { tipo: "poligono"; aneis: LatLon[][] }
  | { tipo: "circulo"; centro: LatLon; raio_m: number }

export type AreaEntrada = {
  chave: string
  tipo: "NOTAM" | "FIXA"
  geometria: GeometriaArea
  limites: [number, number]
  atividade: Intervalo[]
}

export type RotaEntrada = {
  chave: string
  coords: LatLon[]
  nivel_ft: number | null
  eobt: string
  eet: string
  duracao_min?: number
  periodo?: RotaPeriodo | null
}

type Cruzamento = { area: number; distanciaNm: number; fracao: number }

export const FOLGA_PASSAGEM_MIN = 20

export type Preparado = {
  rotas: RotaEntrada[]
  areas: AreaEntrada[]
  cruzamentos: Cruzamento[][]
}

export type MotivoSemImpacto = "altitude" | "validade" | "horario" | "permanente"

export type CruzamentoSemImpacto = {
  chave: string
  tipo: "NOTAM" | "FIXA"
  motivos: MotivoSemImpacto[]
  faixa: [number, number]
}

export type ResultadoRota = {
  ativa: boolean
  notams: string[]
  fixas: string[]
  semImpacto: CruzamentoSemImpacto[]
}

export type Resultado = {
  rotas: Record<string, ResultadoRota>
  notamsAtivos: string[]
}

function boundsDaArea(geometria: GeometriaArea): Bounds | null {
  if (geometria.tipo === "poligono") return boundsFromCoords(geometria.aneis.flat())

  const [lat, lon] = geometria.centro
  const dLat = geometria.raio_m / 111320
  const dLon = geometria.raio_m / (111320 * Math.max(0.01, Math.cos((lat * Math.PI) / 180)))
  return { minLat: lat - dLat, maxLat: lat + dLat, minLon: lon - dLon, maxLon: lon + dLon }
}

function expandir(b: Bounds, metros: number): Bounds {
  const dLat = metros / 111320
  const dLon = metros / (111320 * Math.max(0.01, Math.cos((((b.minLat + b.maxLat) / 2) * Math.PI) / 180)))
  return { minLat: b.minLat - dLat, maxLat: b.maxLat + dLat, minLon: b.minLon - dLon, maxLon: b.maxLon + dLon }
}

function tocam(a: Bounds, b: Bounds) {
  return a.minLat <= b.maxLat && a.maxLat >= b.minLat && a.minLon <= b.maxLon && a.maxLon >= b.minLon
}

export function linhaCruzaGeometria(linha: LatLon[], geometria: GeometriaArea): boolean {
  if (geometria.tipo === "circulo") return lineIntersectsCircle(linha, geometria.centro, geometria.raio_m)
  return geometria.aneis.some((anel) => lineIntersectsPolygon(linha, anel))
}

export function distanciaAoPonto(geometria: GeometriaArea, ponto: LatLon): number {
  if (geometria.tipo === "circulo") {
    return Math.max(0, distanceMeters(ponto, geometria.centro) - geometria.raio_m)
  }

  let menor = Infinity
  for (const anel of geometria.aneis) {
    if (pointInPolygon(ponto, anel)) return 0
    for (let i = 0; i < anel.length - 1; i++) {
      menor = Math.min(menor, segmentDistanceToPointMeters(anel[i], anel[i + 1], ponto))
    }
  }
  return menor
}

function centroDaArea(geometria: GeometriaArea): LatLon {
  if (geometria.tipo === "circulo") return geometria.centro
  const b = boundsFromCoords(geometria.aneis.flat())!
  return [(b.minLat + b.maxLat) / 2, (b.minLon + b.maxLon) / 2]
}

export function fracaoNaRota(rota: LatLon[], alvo: LatLon): number {
  const trechos = rota.slice(1).map((ponto, i) => distanceMeters(rota[i], ponto))
  const total = trechos.reduce((soma, d) => soma + d, 0)
  if (total === 0) return 0

  let melhor = { distancia: Infinity, acumulado: 0 }
  let acumulado = 0

  trechos.forEach((comprimento, i) => {
    const [a, b] = [rota[i], rota[i + 1]]
    const dx = b[1] - a[1]
    const dy = b[0] - a[0]
    const len2 = dx * dx + dy * dy
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((alvo[1] - a[1]) * dx + (alvo[0] - a[0]) * dy) / len2))
    const ponto: LatLon = [a[0] + dy * t, a[1] + dx * t]
    const distancia = distanceMeters(ponto, alvo)
    if (distancia < melhor.distancia) melhor = { distancia, acumulado: acumulado + comprimento * t }
    acumulado += comprimento
  })

  return melhor.acumulado / total
}

export function preparar(rotas: RotaEntrada[], areas: AreaEntrada[]): Preparado {
  const boundsAreas = areas.map((area) => boundsDaArea(area.geometria))

  const cruzamentos = rotas.map((rota) => {
    const boundsRota = boundsFromCoords(rota.coords)
    if (!boundsRota || rota.coords.length < 2) return []

    const rotaExpandida = expandir(boundsRota, 10_000)
    const origem = rota.coords[0]
    const destino = rota.coords[rota.coords.length - 1]
    const result: Cruzamento[] = []

    areas.forEach((area, index) => {
      const b = boundsAreas[index]
      if (!b || !tocam(rotaExpandida, b)) return
      if (!linhaCruzaGeometria(rota.coords, area.geometria)) return

      result.push({
        area: index,
        distanciaNm: Math.min(distanciaAoPonto(area.geometria, origem), distanciaAoPonto(area.geometria, destino)) / NM,
        fracao: fracaoNaRota(rota.coords, centroDaArea(area.geometria))
      })
    })

    return result
  })

  return { rotas, areas, cruzamentos }
}

export function faixaDoVoo(nivel: number | null, distanciaNm: number): [number, number] {
  if (nivel === null) return [0, Infinity]
  return [Math.min(nivel, distanciaNm * FT_POR_NM), nivel]
}

export function analisar(preparado: Preparado, janela: Intervalo): Resultado {
  const rotas: Record<string, ResultadoRota> = {}

  preparado.rotas.forEach((rota, index) => {
    const voos = ocorrencias(rota, janela)
    const resultado: ResultadoRota = { ativa: voos.length > 0, notams: [], fixas: [], semImpacto: [] }

    if (resultado.ativa) {
      const duracao = duracaoMin(rota) * 60_000
      const folga = FOLGA_PASSAGEM_MIN * 60_000

      for (const { area: indiceArea, distanciaNm, fracao } of preparado.cruzamentos[index]) {
        const area = preparado.areas[indiceArea]
        const faixa = faixaDoVoo(rota.nivel_ft, distanciaNm)

        if (area.tipo === "FIXA") {
          resultado.semImpacto.push({ chave: area.chave, tipo: area.tipo, motivos: ["permanente"], faixa })
          continue
        }

        const motivos: MotivoSemImpacto[] = []
        if (faixa[0] > area.limites[1] || faixa[1] < area.limites[0]) motivos.push("altitude")

        const noMesmoHorario = voos.some((voo) => {
          const passagem: Intervalo =
            duracao > 0 && Number.isFinite(voo[0])
              ? [voo[0] + fracao * duracao - folga, voo[0] + fracao * duracao + folga]
              : voo
          const trecho = intersecao(passagem, janela)
          return trecho !== null && area.atividade.some((ativa) => sobrepoe(trecho, ativa))
        })

        if (!noMesmoHorario) {
          const validade: Intervalo = [
            Math.min(...area.atividade.map(([inicio]) => inicio)),
            Math.max(...area.atividade.map(([, fim]) => fim))
          ]
          const algumVooNaValidade = voos.some((voo) => {
            const trecho = intersecao(voo, janela)
            return trecho !== null && sobrepoe(trecho, validade)
          })
          motivos.push(algumVooNaValidade ? "horario" : "validade")
        }

        if (motivos.length) resultado.semImpacto.push({ chave: area.chave, tipo: area.tipo, motivos, faixa })
        else resultado.notams.push(area.chave)
      }
    }

    rotas[rota.chave] = resultado
  })

  const notamsAtivos = preparado.areas
    .filter((area) => area.tipo === "NOTAM" && area.atividade.some((ativa) => sobrepoe(ativa, janela)))
    .map((area) => area.chave)

  return { rotas, notamsAtivos }
}
