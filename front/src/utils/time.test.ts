import { describe, expect, it } from "vitest"
import { coberturaDoRpl, intervaloDaJanela, intervaloNotam, ocorrencias, parseNotamDate } from "./time"

const utc = (texto: string) => Date.parse(`${texto}Z`)

describe("parseNotamDate", () => {
  it("le AAMMDDhhmm em UTC, com ou sem EST", () => {
    expect(parseNotamDate("2610241430")).toBe(utc("2026-10-24T14:30:00"))
    expect(parseNotamDate("2610241430EST")).toBe(utc("2026-10-24T14:30:00"))
  })

  it("PERM, UFN e vazio nao tem data", () => {
    expect(parseNotamDate("PERM")).toBeNull()
    expect(parseNotamDate("UFN")).toBeNull()
    expect(parseNotamDate("")).toBeNull()
  })

  it("intervalo do NOTAM fica aberto onde falta data", () => {
    expect(intervaloNotam({ valid_from: "2610240000", valid_to: "PERM" })).toEqual([utc("2026-10-24T00:00:00"), Infinity])
  })
})

describe("ocorrencias", () => {
  const voo = {
    eobt: "2200",
    eet: "0257",
    duracao_min: 177,
    periodo: { inicio: "2026-10-22", fim: "2026-10-28", dias: [1, 2, 3, 4, 5, 6] }
  }

  it("no dia: inclui o voo da vespera que pousa depois da meia-noite", () => {
    const lista = ocorrencias(voo, intervaloDaJanela({ tipo: "dia", dia: "2026-10-24" }))
    expect(lista.map(([inicio]) => new Date(inicio).toISOString())).toEqual([
      "2026-10-23T22:00:00.000Z",
      "2026-10-24T22:00:00.000Z"
    ])
  })

  it("nao voa no domingo", () => {
    const lista = ocorrencias(voo, intervaloDaJanela({ tipo: "instante", dia: "2026-10-25", minuto: 12 * 60 }))
    expect(lista).toEqual([])
  })

  it("no instante: so se estiver no ar", () => {
    const noAr = ocorrencias(voo, intervaloDaJanela({ tipo: "instante", dia: "2026-10-26", minuto: 23 * 60 }))
    expect(noAr).toHaveLength(1)
  })

  it("fora do periodo nao tem ocorrencia", () => {
    expect(ocorrencias(voo, intervaloDaJanela({ tipo: "dia", dia: "2026-11-10" }))).toEqual([])
  })

  it("todas as datas: um voo por dia de operacao", () => {
    expect(ocorrencias(voo, intervaloDaJanela({ tipo: "todas" }))).toHaveLength(6)
  })

  it("sem periodo nao da para saber: vale a janela toda", () => {
    const janela = intervaloDaJanela({ tipo: "dia", dia: "2026-11-10" })
    expect(ocorrencias({ eobt: "2200", eet: "0100" }, janela)).toEqual([janela])
  })
})

describe("coberturaDoRpl", () => {
  it("pega o primeiro inicio e o ultimo fim", () => {
    expect(
      coberturaDoRpl([
        { periodo: { inicio: "2026-10-24", fim: "2026-10-24", dias: [6] } },
        { periodo: { inicio: "2026-10-22", fim: "2026-10-28", dias: [1] } },
        { periodo: null }
      ])
    ).toEqual({ inicio: "2026-10-22", fim: "2026-10-28" })
  })
})
