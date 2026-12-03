import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { PanelLeftOpen } from "lucide-react"
import { Sidebar, type TabId } from "./components/Sidebar"
import { MapView } from "./components/MapView"
import { LayersPanel } from "./components/LayersPanel"
import { LoadingScreen } from "./components/LoadingScreen"
import { ErrorScreen } from "./components/ErrorScreen"
import { AreaImpactPanel, ManualRouteImpactPanel, RouteDetailsPanel } from "./components/DetailsPanel"
import { AreaRouteReportPanel } from "./components/AreaRouteReportPanel"
import { PlannerSection } from "./components/PlannerSection"
import { PlannerLayer } from "./components/PlannerLayer"
import { ManualRouteSection } from "./components/ManualRouteSection"
import { NotamCommentsBox } from "./components/NotamCommentsBox"
import { useNotamComments } from "./hooks/useNotamComments"
import { FlightsTab } from "./components/FlightsTab"
import { AreasTab } from "./components/AreasTab"
import { NotamsTab } from "./components/NotamsTab"
import { Toaster } from "./components/Toaster"
import { TimeBar } from "./components/TimeBar"
import { UpcomingTab, type VooProximo } from "./components/UpcomingTab"
import { useBootstrapData } from "./hooks/useBootstrapData"
import { useRplAutoRefresh } from "./hooks/useRplAutoRefresh"
import { WeatherControl } from "./components/WeatherControl"
import type { StatusTempo } from "./services/api"
import { usePlanner } from "./hooks/usePlanner"
import { useSelection } from "./hooks/useSelection"
import { useLayers } from "./hooks/useLayers"
import { useManualRoute } from "./hooks/useManualRoute"
import { useManualTemporaryAreas } from "./hooks/useManualTemporaryAreas"
import { useOperationalAreas } from "./hooks/useOperationalAreas"
import { OperationalAreasSection } from "./components/OperationalAreasSection"
import { useMapAreas } from "./hooks/useMapAreas"
import { useNotamReadState } from "./hooks/useNotamReadState"
import { usePreference } from "./hooks/usePreference"
import { useToasts } from "./hooks/useToasts"
import { useNotams } from "./hooks/useNotams"
import { usePermanentAreas } from "./hooks/usePermanentAreas"
import { useAnalysisWindow } from "./hooks/useAnalysisWindow"
import { useNotamHistory } from "./hooks/useNotamHistory"
import { useImpactAnalysis } from "./hooks/useImpactAnalysis"
import { abaDaUrl, janelaDaUrl, useUrlState } from "./hooks/useUrlState"
import { plannerApi, type AirwayLevel, type NavSource } from "./services/plannerApi"
import { getNavaids, getWaypoints, importRplXlsx, type Navaid, type Waypoint } from "./services/api"
import type { AreaFixa, AreaNotamCsv, CruzamentoSemImpactoRota, FiltroImpacto, RotaAnalisada, TipoImpacto } from "./types"
import { areaFixaKey, areaNotamKey, rotaKey } from "./app/keys"
import { ocorrencias, type Intervalo, type Janela } from "./utils/time"
import { areasCruzadasPelaLinha, rotaCasaNoFiltro, rotasAfetadasPorArea, rotasQueCruzamSemImpacto } from "./utils/impact"
import { normalizeLine } from "./utils/normalizers"

const SEM_ROTAS: RotaAnalisada[] = []
const JANELA_INICIAL = janelaDaUrl()
const ABA_INICIAL = abaDaUrl()

function textoDaJanela(janela: Janela): string {
  if (janela.tipo === "todas") return "Considerando todos os dias em que cada voo opera."
  const dia = janela.dia.split("-").reverse().join("/")
  if (janela.tipo === "dia") return `Voos de ${dia} (UTC), com o NOTAM válido durante o voo.`
  const hora = `${String(Math.floor(janela.minuto / 60)).padStart(2, "0")}:${String(janela.minuto % 60).padStart(2, "0")}Z`
  return `Voos no ar em ${dia} às ${hora}, com o NOTAM válido nesse instante.`
}
const TELA_ESTREITA = typeof window !== "undefined" && window.matchMedia("(max-width: 900px)").matches

function useListaSobDemanda<T>(ativo: boolean, carregar: () => Promise<T[]>, rotulo: string) {
  const [lista, setLista] = useState<T[] | null>(null)

  useEffect(() => {
    if (!ativo || lista !== null) return

    let montado = true
    carregar().then(
      (resultado) => {
        if (montado) setLista(Array.isArray(resultado) ? resultado : [])
      },
      (err) => console.error(`Erro ao carregar ${rotulo}:`, err)
    )

    return () => {
      montado = false
    }
  }, [ativo, lista, carregar, rotulo])

  return lista ?? []
}

function useNavSources() {
  const [fontes, setFontes] = useState<NavSource[]>([])
  const [fonte, setFonte] = useState<string | null>(null)

  useEffect(() => {
    let montado = true

    plannerApi.sources().then(
      (sources) => {
        if (!montado) return
        setFontes(sources)
        setFonte(sources.find((source) => source.default)?.id ?? "")
      },
      (err) => {
        console.error("Erro ao carregar fontes de navegação:", err)
        if (montado) setFonte("")
      }
    )

    return () => {
      montado = false
    }
  }, [])

  return { fontes, fonte, setFonte }
}

export default function App() {
  const nav = useNavSources()
  const { toasts, avisar, fechar: fecharToast } = useToasts()
  const comentarios = useNotamComments(avisar)
  const { data, loading, error, carregar } = useBootstrapData(nav.fonte)
  const sincronizarRpl = useRplAutoRefresh(carregar, avisar)

  const planner = usePlanner(nav.fonte)
  const manualRoute = useManualRoute(nav.fonte)
  const layers = useLayers()
  const selection = useSelection()

  const [plannerLevel, setPlannerLevel] = useState<AirwayLevel | null>(null)
  const [filtroImpacto, setFiltroImpacto] = useState<FiltroImpacto>("TODAS")
  const [sidebarAberta, setSidebarAberta] = usePreference("megamap.sidebar", !TELA_ESTREITA)
  const [abaSalva, setAba] = usePreference<TabId>("megamap.aba", "proximas")
  const [abaDoLink, setAbaDoLink] = useState(ABA_INICIAL)
  const aba = abaDoLink ?? abaSalva
  const trocarAba = useCallback((proxima: TabId) => {
    setAbaDoLink(null)
    setAba(proxima)
  }, [setAba])
  const [relatorioAberto, setRelatorioAberto] = useState(false)
  const [painelRotaManualFechado, setPainelRotaManualFechado] = useState(false)

  const camadas = layers.visiveis
  const waypoints = useListaSobDemanda<Waypoint>(camadas.waypoints, getWaypoints, "waypoints")
  const navaids = useListaSobDemanda<Navaid>(camadas.vor || camadas.ndb, getNavaids, "navaids")

  const manualAreas = useManualTemporaryAreas(selection.area, selection.limparArea)
  const operationalAreas = useOperationalAreas()

  const notamFeed = useNotams(avisar)
  const notamRead = useNotamReadState(notamFeed.notams, avisar)
  const permanentes = usePermanentAreas()
  const rotasTodas = data?.rotas_analisadas ?? SEM_ROTAS
  const analise = useAnalysisWindow(rotasTodas, JANELA_INICIAL)
  const [campoSalvo, setCampoTempo] = usePreference("megamap.tempoCampo", "precipitationIntensity")
  const [statusTempo, setStatusTempo] = useState<StatusTempo | null>(null)
  const camposTempo = statusTempo?.campos ?? ["precipitationIntensity"]
  const campoTempo = camposTempo.includes(campoSalvo) ? campoSalvo : camposTempo[0]
  const horarioTempo = useMemo(() => {
    if (statusTempo?.atualizar === false) return "now"
    const j = analise.janela
    if (j.tipo === "instante") return `${j.dia}T${String(Math.floor(j.minuto / 60)).padStart(2, "0")}:00:00Z`
    if (j.tipo === "dia") {
      const hoje = new Date().toISOString().slice(0, 10)
      return j.dia === hoje ? "now" : `${j.dia}T12:00:00Z`
    }
    return "now"
  }, [analise.janela, statusTempo?.atualizar])
  const notamsDoPeriodo = useNotamHistory(analise.janela, notamRead.notams)
  const areas = useMapAreas(permanentes.areas, notamsDoPeriodo, manualAreas.areasTemporarias)
  const [horasProximas, setHorasProximas] = usePreference("megamap.proximasHoras", 12)
  const [inicioEscolhido, setInicioEscolhido] = useState<number | null>(null)
  const [agora, setAgora] = useState(() => Math.floor(Date.now() / 60_000) * 60_000)
  useEffect(() => {
    const timer = window.setInterval(() => setAgora(Math.floor(Date.now() / 60_000) * 60_000), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  const inicioProximas = inicioEscolhido ?? agora
  const janelaProximas = useMemo<Intervalo>(
    () => [inicioProximas, inicioProximas + horasProximas * 3_600_000],
    [inicioProximas, horasProximas]
  )

  const { resultado, resultadoExtra, calculando } = useImpactAnalysis(
    rotasTodas,
    areas.notams,
    areas.fixas,
    analise.janela,
    janelaProximas
  )

  const notamsPorChave = useMemo(() => new Map(areas.notams.map((n) => [areaNotamKey(n), n])), [areas.notams])

  const voosProximos = useMemo(() => {
    if (!resultadoExtra) return []
    const numeroPorChave = new Map(areas.notams.map((n) => [areaNotamKey(n), n.numero_notam || n.nome]))
    const lista: (VooProximo & { chaves: string[] })[] = []

    for (const rota of rotasTodas) {
      const r = resultadoExtra.rotas[rotaKey(rota)]
      if (!r?.ativa || r.notams.length === 0) continue
      const [primeira] = ocorrencias(rota, janelaProximas)
      if (!primeira) continue
      lista.push({
        rota,
        decolagem: Number.isFinite(primeira[0]) ? primeira[0] : janelaProximas[0],
        notams: r.notams.map((chave) => numeroPorChave.get(chave) ?? chave),
        chaves: r.notams
      })
    }

    return lista.sort((a, b) => a.decolagem - b.decolagem)
  }, [resultadoExtra, rotasTodas, areas.notams, janelaProximas])

  const avisados = useRef(new Set<string>())
  useEffect(() => {
    if (inicioEscolhido !== null) return
    const porNotam = new Map<string, number>()
    for (const voo of voosProximos) for (const chave of voo.chaves) porNotam.set(chave, (porNotam.get(chave) ?? 0) + 1)

    for (const chave of notamFeed.novos) {
      const voos = porNotam.get(chave)
      if (!voos || avisados.current.has(chave)) continue
      avisados.current.add(chave)
      const numero = areas.notams.find((n) => areaNotamKey(n) === chave)?.numero_notam ?? "novo"
      avisar("erro", `NOTAM ${numero} afeta ${voos} voo${voos === 1 ? "" : "s"} nas próximas ${horasProximas} h`)
    }
  }, [voosProximos, notamFeed.novos, inicioEscolhido, areas.notams, horasProximas, avisar])

  const rotasAnalisadas = useMemo(() => {
    const notamPorChave = new Map<string, AreaNotamCsv>(areas.notams.map((n) => [areaNotamKey(n), n]))
    const fixaPorChave = new Map<string, AreaFixa>(areas.fixas.map((f) => [areaFixaKey(f), f]))
    const result: RotaAnalisada[] = []

    for (const rota of rotasTodas) {
      const r = resultado?.rotas[rotaKey(rota)]
      if (resultado && !r?.ativa) continue

      const temporarias = (r?.notams ?? []).map((chave) => notamPorChave.get(chave)).filter(Boolean) as AreaNotamCsv[]
      const fixas = (r?.fixas ?? []).map((chave) => fixaPorChave.get(chave)).filter(Boolean) as AreaFixa[]
      const tipo: TipoImpacto =
        temporarias.length && fixas.length ? "AMBAS" : temporarias.length ? "TEMPORARIA" : fixas.length ? "PERMANENTE" : "NENHUM"

      const semImpacto: CruzamentoSemImpactoRota[] = []
      for (const c of r?.semImpacto ?? []) {
        const area = c.tipo === "NOTAM" ? notamPorChave.get(c.chave) : fixaPorChave.get(c.chave)
        if (area) semImpacto.push({ tipo: c.tipo, area, motivos: c.motivos, faixa: c.faixa })
      }

      result.push({
        ...rota,
        impactos_temporarias: temporarias,
        impactos_fixas: fixas,
        impactada_temporaria: temporarias.length > 0,
        impactada_fixa: fixas.length > 0,
        impactada: tipo !== "NENHUM",
        tipo_impacto: tipo,
        cruza_sem_impacto: semImpacto,
        status: tipo !== "NENHUM" ? "IMPACTADA" : semImpacto.some((c) => c.tipo === "NOTAM") ? "CRUZA" : "LIVRE"
      })
    }

    return result
  }, [rotasTodas, resultado, areas.notams, areas.fixas])

  const rotas = useMemo(() => {
    return rotasAnalisadas.filter((rota) => rotaCasaNoFiltro(rota, filtroImpacto))
  }, [rotasAnalisadas, filtroImpacto])

  const rotaSelecionada = useMemo(() => {
    if (!selection.rotaKeySelecionada) return null
    return rotasAnalisadas.find((rota) => rotaKey(rota) === selection.rotaKeySelecionada) ?? null
  }, [rotasAnalisadas, selection.rotaKeySelecionada])

  const notamsAtivos = useMemo(() => (resultado ? new Set(resultado.notamsAtivos) : null), [resultado])

  const notamsVisiveis = useMemo(() => {
    if (!notamsAtivos) return areas.notams
    return areas.notams.filter((notam) => {
      const chave = areaNotamKey(notam)
      return notamsAtivos.has(chave) || (selection.area?.tipo === "NOTAM" && selection.area.chave === chave)
    })
  }, [areas.notams, notamsAtivos, selection.area])

  const rotasAfetadasPelaArea = useMemo(() => {
    return selection.area ? rotasAfetadasPorArea(selection.area, areas, rotas) : null
  }, [selection.area, areas, rotas])

  const chavesRotasAfetadasPelaArea = useMemo(() => {
    return rotasAfetadasPelaArea ? new Set(rotasAfetadasPelaArea.map(rotaKey)) : null
  }, [rotasAfetadasPelaArea])

  const rotasCruzamArea = useMemo(() => {
    return selection.area ? rotasQueCruzamSemImpacto(selection.area, rotas) : []
  }, [selection.area, rotas])

  const chavesRotasCruzamArea = useMemo(() => {
    return selection.area ? new Set(rotasCruzamArea.map(({ rota }) => rotaKey(rota))) : null
  }, [selection.area, rotasCruzamArea])

  useUrlState({
    janela: analise.janela,
    aba,
    rotaSelecionada,
    areaSelecionada: selection.area,
    rotas: rotasAnalisadas,
    notams: areas.notams,
    selecionarRota: selection.selecionarRota,
    selecionarArea: selection.selecionarArea
  })

  const selecionarArea = useCallback((area: Parameters<typeof selection.selecionarArea>[0]) => {
    if (area.tipo === "NOTAM") notamFeed.marcarVisto(area.chave)
    selection.selecionarArea(area)
  }, [selection, notamFeed])

  const rotaManual = useMemo(() => {
    if (!manualRoute.rota) return null

    const coords = normalizeLine(manualRoute.rota.coords_latlon)
    return coords.length >= 2 ? { ...manualRoute.rota, coords_latlon: coords } : null
  }, [manualRoute.rota])

  const areasCruzadasRotaManual = useMemo(() => {
    return rotaManual ? areasCruzadasPelaLinha(rotaManual.coords_latlon, areas) : []
  }, [rotaManual, areas])

  useEffect(() => {
    setPainelRotaManualFechado(false)
  }, [manualRoute.rota])

  useEffect(() => {
    if (data && error) avisar("erro", error)
  }, [data, error, avisar])

  const importarRpl = useCallback(async (file: File) => {
    try {
      const result = await importRplXlsx(file)
      await carregar()
      await sincronizarRpl()

      avisar(
        "ok",
        `${result.imported} voos importados de ${result.filename}` +
          (result.ignored > 0 ? ` (${result.ignored} linhas ignoradas)` : "")
      )
    } catch (err) {
      avisar("erro", err instanceof Error ? err.message : "Erro ao importar a planilha RPL")
    }
  }, [carregar, avisar, sincronizarRpl])

  if (!data && (loading || nav.fonte === null)) {
    return <LoadingScreen />
  }

  if (!data) {
    return <ErrorScreen error={error} onRetry={() => void carregar()} />
  }

  const numeroSelecionado =
    selection.area?.tipo === "NOTAM"
      ? areas.notams.find((n) => areaNotamKey(n) === selection.area!.chave)?.numero_notam?.toUpperCase() ?? null
      : null

  let painelDetalhes = null

  if (rotaSelecionada) {
    painelDetalhes = <RouteDetailsPanel rota={rotaSelecionada} onClose={selection.limparRota} />
  } else if (selection.area) {
    painelDetalhes = (
      <AreaImpactPanel
        area={selection.area}
        rotas={rotasAfetadasPelaArea ?? []}
        cruzamSemImpacto={rotasCruzamArea}
        comentarios={
          numeroSelecionado ? <NotamCommentsBox numero={numeroSelecionado} comentarios={comentarios} /> : null
        }
        janelaTexto={selection.area.tipo === "MANUAL" ? "Área manual: conta só a geometria, sem horário nem altitude." : textoDaJanela(analise.janela)}
        onClose={selection.limparArea}
        onSelecionarRota={selection.selecionarRota}
      />
    )
  } else if (rotaManual && !painelRotaManualFechado) {
    painelDetalhes = (
      <ManualRouteImpactPanel
        rota={rotaManual}
        areas={areasCruzadasRotaManual}
        onClose={() => setPainelRotaManualFechado(true)}
      />
    )
  }

  return (
    <div className={`app-shell ${sidebarAberta ? "" : "sidebar-closed"}`}>
      {sidebarAberta && (
        <Sidebar
          aba={aba}
          onAbaChange={trocarAba}
          onFechar={() => setSidebarAberta(false)}
          navSources={nav.fontes}
          navSource={nav.fonte}
          onNavSourceChange={nav.setFonte}
          contadores={{
            proximas: voosProximos.length,
            voos: rotasAnalisadas.length,
            areas: manualAreas.areasTemporarias.length,
            notams: notamRead.notams.filter((notam) => !notam.lido).length
          }}
          paineis={{
            proximas: (
              <UpcomingTab
                voos={voosProximos}
                inicio={inicioProximas}
                aoVivo={inicioEscolhido === null}
                horas={horasProximas}
                onHorasChange={setHorasProximas}
                onInicioChange={setInicioEscolhido}
                onSelecionarRota={(rota, decolagem) => {
                  analise.setJanela({ tipo: "dia", dia: new Date(decolagem).toISOString().slice(0, 10) })
                  if (selection.rotaKeySelecionada !== rotaKey(rota)) selection.selecionarRota(rota)
                }}
                calculando={!resultadoExtra}
                notamsPorChave={notamsPorChave}
              />
            ),
            planejar: (
              <>
                <PlannerSection planner={planner} source={nav.fonte} level={plannerLevel} setLevel={setPlannerLevel} notams={areas.notams} />
                <ManualRouteSection manualRoute={manualRoute} source={nav.fonte} notams={areas.notams} />
              </>
            ),
            voos: (
              <FlightsTab
                totalRotas={rotasAnalisadas.length}
                rotas={rotas}
                filtroImpacto={filtroImpacto}
                setFiltroImpacto={setFiltroImpacto}
                rotaSelecionadaKey={selection.rotaKeySelecionada}
                onSelecionarRota={selection.selecionarRota}
                onImportarRpl={importarRpl}
                ocupado={loading}
              />
            ),
            areas: (
              <>
              <OperationalAreasSection operationalAreas={operationalAreas} />
              <AreasTab
                manualAreas={manualAreas}
                areaSelecionada={selection.area}
                onSelecionarArea={selecionarArea}
                onAbrirRelatorio={() => setRelatorioAberto(true)}
              />
              </>
            ),
            notams: (
              <NotamsTab
                notams={notamsDoPeriodo}
                salvando={notamRead.salvando}
                areaSelecionada={selection.area}
                onSelecionarArea={selecionarArea}
                onMarcarLido={(notam, lido) => {
                  notamFeed.marcarVisto(areaNotamKey(notam))
                  void notamRead.marcar(notam, lido)
                }}
                ativos={notamsAtivos}
                comentarios={comentarios.porNumero}
                novos={notamFeed.novos}
                atualizadoEm={notamFeed.atualizadoEm}
                carregando={notamFeed.carregando}
                erro={notamFeed.erro}
                onAtualizar={() => void notamFeed.atualizar()}
              />
            )
          }}
        />
      )}

      <main className="content">
        <div className="map-area">
          <MapView
            camadas={camadas}
            baseMap={layers.baseMap}
            tempo={camadas.tempo ? { campo: campoTempo, horario: horarioTempo, zoomMax: statusTempo?.zoom_max ?? 3 } : null}
            aeroportos={data.aeroportos}
            waypoints={waypoints}
            navaids={navaids}
            areas={areas}
            areasOperacionais={operationalAreas.areas}
            notamsVisiveis={notamsVisiveis}
            rotas={rotas}
            aeroviasAlta={data.aerovias_alta}
            aeroviasBaixa={data.aerovias_baixa}
            aeroviasUruguai={data.aerovias_uruguay}
            manualRoute={rotaManual}
            areasCruzadasRotaManual={areasCruzadasRotaManual}
            rotaSelecionadaKey={selection.rotaKeySelecionada}
            areaSelecionada={selection.area}
            chavesRotasAfetadasPelaArea={chavesRotasAfetadasPelaArea}
            chavesRotasCruzamArea={chavesRotasCruzamArea}
            onSelecionarRota={selection.selecionarRota}
            onSelecionarArea={selecionarArea}
            onLimparSelecoes={selection.limpar}
          >
            <PlannerLayer
              planner={planner}
              source={nav.fonte}
              level={plannerLevel}
              showNetwork={camadas.malhaFonte}
              showFixes={camadas.nomesFixos}
            />
          </MapView>

          <div className="map-toolbar">
            {!sidebarAberta && (
              <button type="button" className="map-btn" onClick={() => setSidebarAberta(true)}>
                <PanelLeftOpen size={16} />
                <span>Painel</span>
              </button>
            )}
            <LayersPanel layers={layers} />
          </div>

          {loading && <div className="map-status" role="status">Atualizando dados...</div>}

          {camadas.tempo ? (
            <WeatherControl campo={campoTempo} onCampoChange={setCampoTempo} horario={horarioTempo} onStatus={setStatusTempo} />
          ) : null}

          <TimeBar
            janela={analise.janela}
            onChange={analise.setJanela}
            cobertura={analise.cobertura}
            calculando={calculando}
            voosAtivos={rotasAnalisadas.length}
            notamsAtivos={notamsAtivos?.size ?? areas.notams.length}
          />
        </div>

        {painelDetalhes}

        {relatorioAberto && (
          <AreaRouteReportPanel
            areas={manualAreas.areasTemporarias.filter((area) => area.ativa !== false)}
            rotas={rotasAnalisadas}
            onClose={() => setRelatorioAberto(false)}
            onSelecionarRota={(rota) => {
              setRelatorioAberto(false)
              selection.selecionarRota(rota)
            }}
          />
        )}
      </main>

      <Toaster toasts={toasts} onClose={fecharToast} />
    </div>
  )
}
