import { describe, expect, it } from "vitest"
import { analisar, preparar, type AreaEntrada, type RotaEntrada } from "./impactEngine"
import { intervaloDaJanela, SEMPRE } from "./time"
import type { LatLon } from "../types"

const quadrado = (lat: number, lon: number, lado = 1): LatLon[] => [
  [lat, lon],
  [lat, lon + lado],
  [lat + lado, lon + lado],
  [lat + lado, lon],
  [lat, lon]
]

const voo: RotaEntrada = {
  chave: "V1",
  coords: [
    [-10, -50],
    [-10, -40]
  ],
  nivel_ft: 35000,
  eobt: "1200",
  eet: "0200",
  duracao_min: 120,
  periodo: { inicio: "2026-11-10", fim: "2026-11-10", dias: [1, 2, 3, 4, 5, 6, 7] }
}

const notam = (parcial: Partial<AreaEntrada>): AreaEntrada => ({
  chave: "N1",
  tipo: "NOTAM",
  geometria: { tipo: "poligono", aneis: [quadrado(-10.5, -45.5)] },
  limites: [0, Infinity],
  atividade: [SEMPRE],
  ...parcial
})

const dia = intervaloDaJanela({ tipo: "dia", dia: "2026-11-10" })
const rodar = (areas: AreaEntrada[], janela = dia) => analisar(preparar([voo], areas), janela).rotas.V1

describe("analisar", () => {
  it("cruza a area, no horario e na altitude: impactado", () => {
    expect(rodar([notam({})]).notams).toEqual(["N1"])
  })

  it("area abaixo do nivel de cruzeiro, longe dos aeroportos: nao impacta", () => {
    expect(rodar([notam({ limites: [0, 5000] })]).notams).toEqual([])
  })

  it("area baixa perto da origem: impacta, porque o voo esta subindo", () => {
    const pertoDaOrigem = notam({ geometria: { tipo: "poligono", aneis: [quadrado(-10.2, -49.8, 0.4)] }, limites: [0, 5000] })
    expect(rodar([pertoDaOrigem]).notams).toEqual(["N1"])
  })

  it("NOTAM que so vale depois do pouso: nao impacta", () => {
    const tarde: AreaEntrada = notam({ atividade: [[Date.parse("2026-11-10T15:00:00Z"), Infinity]] })
    expect(rodar([tarde]).notams).toEqual([])
  })

  it("instante fora do voo: o voo nem esta ativo", () => {
    const resultado = rodar([notam({})], intervaloDaJanela({ tipo: "instante", dia: "2026-11-10", minuto: 18 * 60 }))
    expect(resultado.ativa).toBe(false)
    expect(resultado.notams).toEqual([])
  })

  it("circulo que a rota atravessa", () => {
    const circulo = notam({ geometria: { tipo: "circulo", centro: [-10, -45], raio_m: 20_000 } })
    expect(rodar([circulo]).notams).toEqual(["N1"])
  })

  it("area permanente nao e impacto: so cruzamento", () => {
    const r = rodar([notam({ chave: "F1", tipo: "FIXA" })])
    expect(r.fixas).toEqual([])
    expect(r.semImpacto.map((c) => [c.chave, c.motivos])).toEqual([["F1", ["permanente"]]])
  })

  it("lista os NOTAMs validos na janela", () => {
    const futuro = notam({ chave: "N2", atividade: [[Date.parse("2026-12-01T00:00:00Z"), Infinity]] })
    expect(analisar(preparar([voo], [notam({}), futuro]), dia).notamsAtivos).toEqual(["N1"])
  })
})
