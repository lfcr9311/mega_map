/// <reference lib="webworker" />
import { analisar, preparar, type AreaEntrada, type Preparado, type RotaEntrada } from "../utils/impactEngine"
import type { Intervalo } from "../utils/time"

export type MensagemParaWorker =
  | { tipo: "dados"; rotas: RotaEntrada[]; areas: AreaEntrada[] }
  | { tipo: "janela"; canal: string; id: number; janela: Intervalo }

let preparado: Preparado | null = null

self.onmessage = (event: MessageEvent<MensagemParaWorker>) => {
  const msg = event.data

  if (msg.tipo === "dados") {
    preparado = preparar(msg.rotas, msg.areas)
    return
  }

  if (!preparado) return
  self.postMessage({ canal: msg.canal, id: msg.id, resultado: analisar(preparado, msg.janela) })
}
