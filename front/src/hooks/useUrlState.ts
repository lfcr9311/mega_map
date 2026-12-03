import { useEffect, useRef } from "react"
import type { AreaNotamCsv, RotaAnalisada } from "../types"
import type { AreaMapaSelecionada, AreaSelecionadaNaoNula } from "../app/types"
import { areaNotamKey } from "../app/keys"
import type { Janela } from "../utils/time"
import type { TabId } from "../components/Sidebar"

const ABAS: TabId[] = ["proximas", "planejar", "voos", "areas", "notams"]

function lerHash() {
  try {
    return new URLSearchParams(window.location.hash.slice(1))
  } catch {
    return new URLSearchParams()
  }
}

export function janelaDaUrl(): Janela | null {
  const params = lerHash()
  const data = params.get("data")

  if (data === "todas") return { tipo: "todas" }
  if (!data || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return null

  const hora = Number(params.get("hora"))
  return params.has("hora") && hora >= 0 && hora < 1440
    ? { tipo: "instante", dia: data, minuto: Math.round(hora) }
    : { tipo: "dia", dia: data }
}

export function abaDaUrl(): TabId | null {
  const aba = lerHash().get("aba") as TabId | null
  return aba && ABAS.includes(aba) ? aba : null
}

const idVoo = (rota: RotaAnalisada) => `${rota.ident}.${rota.origem}.${rota.eobt}`
const idNotam = (notam: AreaNotamCsv) => notam.numero_notam || notam.nome

type Params = {
  janela: Janela
  aba: TabId
  rotaSelecionada: RotaAnalisada | null
  areaSelecionada: AreaMapaSelecionada
  rotas: RotaAnalisada[]
  notams: AreaNotamCsv[]
  selecionarRota: (rota: RotaAnalisada) => void
  selecionarArea: (area: AreaSelecionadaNaoNula) => void
}

export function useUrlState(p: Params) {
  const aplicado = useRef(false)
  const pendente = useRef(lerHash())

  useEffect(() => {
    if (aplicado.current) return

    const voo = pendente.current.get("voo")
    const notam = pendente.current.get("notam")
    if (!voo && !notam) {
      aplicado.current = true
      return
    }

    if (voo && p.rotas.length > 0) {
      const rota = p.rotas.find((item) => idVoo(item) === voo)
      if (rota) p.selecionarRota(rota)
      aplicado.current = true
    }

    if (notam && p.notams.length > 0) {
      const area = p.notams.find((item) => idNotam(item) === notam || item.duplicatas?.includes(notam))
      if (area) p.selecionarArea({ tipo: "NOTAM", chave: areaNotamKey(area), nome: area.nome })
      aplicado.current = true
    }
  }, [p.rotas, p.notams, p.selecionarRota, p.selecionarArea])

  useEffect(() => {
    if (!aplicado.current) return

    const params = new URLSearchParams()
    params.set("aba", p.aba)

    if (p.janela.tipo === "todas") params.set("data", "todas")
    else {
      params.set("data", p.janela.dia)
      if (p.janela.tipo === "instante") params.set("hora", String(p.janela.minuto))
    }

    if (p.rotaSelecionada) params.set("voo", idVoo(p.rotaSelecionada))

    if (p.areaSelecionada?.tipo === "NOTAM") {
      const notam = p.notams.find((item) => areaNotamKey(item) === p.areaSelecionada?.chave)
      if (notam) params.set("notam", idNotam(notam))
    }

    const hash = `#${params.toString()}`
    if (hash !== window.location.hash) {
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}${hash}`)
    }
  }, [p.aba, p.janela, p.rotaSelecionada, p.areaSelecionada, p.notams])
}

