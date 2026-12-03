import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { AreaFixa, AreaNotamCsv, RotaAnalisada } from "../types"
import { areaFixaKey, areaNotamKey, rotaKey } from "../app/keys"
import { analisar, preparar, type AreaEntrada, type Resultado, type RotaEntrada } from "../utils/impactEngine"
import { hasCircleGeometry, limitesFt } from "../utils/notam"
import { intervaloDaJanela, SEMPRE, type Intervalo, type Janela } from "../utils/time"
import { atividadeDoNotam } from "../utils/notamSchedule"
import type { MensagemParaWorker } from "../workers/impact.worker"

function entradasDasAreas(notams: AreaNotamCsv[], fixas: AreaFixa[]): AreaEntrada[] {
  const areas: AreaEntrada[] = notams.map((notam) => ({
    chave: areaNotamKey(notam),
    tipo: "NOTAM",
    geometria: hasCircleGeometry(notam)
      ? { tipo: "circulo", centro: notam.center, raio_m: notam.radius_m }
      : { tipo: "poligono", aneis: [notam.coords_latlon] },
    limites: limitesFt(notam.f, notam.g),
    atividade: atividadeDoNotam(notam)
  }))

  for (const area of fixas) {
    areas.push({
      chave: areaFixaKey(area),
      tipo: "FIXA",
      geometria: { tipo: "poligono", aneis: area.coords_latlon },
      limites: limitesFt(area.f, area.g),
      atividade: [SEMPRE]
    })
  }

  return areas
}

function entradasDasRotas(rotas: RotaAnalisada[]): RotaEntrada[] {
  return rotas.map((rota) => ({
    chave: rotaKey(rota),
    coords: rota.coords_latlon,
    nivel_ft: rota.nivel_ft ?? null,
    eobt: rota.eobt,
    eet: rota.eet,
    duracao_min: rota.duracao_min,
    periodo: rota.periodo
  }))
}

type Resposta = { canal: string; id: number; resultado: Resultado }

export function useImpactAnalysis(
  rotas: RotaAnalisada[],
  notams: AreaNotamCsv[],
  fixas: AreaFixa[],
  janela: Janela,
  janelaExtra: Intervalo | null = null
) {
  const [resultado, setResultado] = useState<Resultado | null>(null)
  const [resultadoExtra, setResultadoExtra] = useState<Resultado | null>(null)
  const [calculando, setCalculando] = useState(false)
  const worker = useRef<Worker | null>(null)
  const ultimoId = useRef<Record<string, number>>({ principal: 0, extra: 0 })

  useEffect(() => {
    if (typeof Worker === "undefined") return

    const instancia = new Worker(new URL("../workers/impact.worker.ts", import.meta.url), { type: "module" })
    instancia.onmessage = (event: MessageEvent<Resposta>) => {
      const { canal, id, resultado: r } = event.data
      if (id !== ultimoId.current[canal]) return
      if (canal === "principal") {
        setResultado(r)
        setCalculando(false)
      } else {
        setResultadoExtra(r)
      }
    }

    worker.current = instancia
    return () => {
      instancia.terminate()
      worker.current = null
    }
  }, [])

  const [notamsEstaveis, setNotamsEstaveis] = useState(notams)
  useEffect(() => {
    const timer = window.setTimeout(() => setNotamsEstaveis(notams), 600)
    return () => window.clearTimeout(timer)
  }, [notams])

  const entradas = useMemo(
    () => ({ rotas: entradasDasRotas(rotas), areas: entradasDasAreas(notamsEstaveis, fixas) }),
    [rotas, notamsEstaveis, fixas]
  )

  useEffect(() => {
    const msg: MensagemParaWorker = { tipo: "dados", ...entradas }
    worker.current?.postMessage(msg)
  }, [entradas])

  const pedir = useCallback((canal: string, intervalo: Intervalo, aplicar: (r: Resultado) => void) => {
    const id = ++ultimoId.current[canal]

    if (worker.current) {
      const msg: MensagemParaWorker = { tipo: "janela", canal, id, janela: intervalo }
      worker.current.postMessage(msg)
      return
    }

    aplicar(analisar(preparar(entradas.rotas, entradas.areas), intervalo))
  }, [entradas])

  const intervalo = useMemo(() => intervaloDaJanela(janela), [janela])

  useEffect(() => {
    setCalculando(true)
    pedir("principal", intervalo, (r) => {
      setResultado(r)
      setCalculando(false)
    })
  }, [pedir, intervalo])

  const extraInicio = janelaExtra?.[0]
  const extraFim = janelaExtra?.[1]

  useEffect(() => {
    if (extraInicio === undefined || extraFim === undefined) {
      setResultadoExtra(null)
      return
    }
    pedir("extra", [extraInicio, extraFim], setResultadoExtra)
  }, [pedir, extraInicio, extraFim])

  return { resultado, resultadoExtra, calculando }
}
