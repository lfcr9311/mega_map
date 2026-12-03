import { useEffect, useMemo, useState, type ReactNode } from "react"
import { MapContainer, TileLayer } from "react-leaflet"
import {
  getFirs,
  getWorldFirs,
  type FirArea,
  type ManualRouteResponse,
  type Navaid,
  type Waypoint,
  type WorldFir
} from "../services/api"
import type { AeroviaLinha, Airport, AreaOperacional, RotaAnalisada } from "../types"
import type { AreaMapaSelecionada, AreaSelecionadaNaoNula } from "../app/types"
import { areaFixaKey, areaManualKey, areaNotamKey, rotaKey } from "../app/keys"
import type { AreaImpactada, AreasDoMapa } from "../utils/impact"
import { normalizeRing } from "../utils/normalizers"
import { COR_AEROVIA_ALTA, COR_AEROVIA_BAIXA, COR_AEROVIA_URUGUAI } from "../map/colors"
import { BASE_MAPS, STACK, type BaseMapId, type LayerVisibility } from "../map/layers"
import { StackProvider, StackedGroup } from "../map/StackedGroup"
import { FitToSelection, MapClickHandler, ResizeAwareMap } from "../map/MapHelpers"
import { BrazilFirsLayer, WorldFirsLayer } from "../map/FirsLayer"
import { WeatherLayer } from "../map/WeatherLayer"
import { FirLabelsLayer, pontoDoRotulo, tamanhoFir, type FirLabel } from "../map/FirLabelsLayer"
import { AirwaysLayer } from "../map/AirwaysLayer"
import { AirportsLayer, NavaidsLayer, WaypointsLayer, isNdb } from "../map/PointsLayers"
import { FixedAreasLayer, ManualAreasLayer, NotamAreasLayer, OperationalAreasLayer } from "../map/AreasLayers"
import { ManualRouteLayer, RplRoutesLayer } from "../map/RoutesLayers"

type Props = {
  camadas: LayerVisibility
  baseMap: BaseMapId
  aeroportos: Airport[]
  waypoints: Waypoint[]
  navaids: Navaid[]
  areas: AreasDoMapa
  areasOperacionais: AreaOperacional[]
  notamsVisiveis: AreasDoMapa["notams"]
  rotas: RotaAnalisada[]
  aeroviasAlta: AeroviaLinha[]
  aeroviasBaixa: AeroviaLinha[]
  aeroviasUruguai: AeroviaLinha[]
  manualRoute: ManualRouteResponse | null
  areasCruzadasRotaManual: AreaImpactada[]
  rotaSelecionadaKey: string | null
  areaSelecionada: AreaMapaSelecionada
  chavesRotasAfetadasPelaArea: Set<string> | null
  chavesRotasCruzamArea: Set<string> | null
  onSelecionarRota: (rota: RotaAnalisada | null) => void
  onSelecionarArea: (area: AreaSelecionadaNaoNula) => void
  onLimparSelecoes: () => void
  children?: ReactNode
  tempo?: { campo: string; horario: string; zoomMax: number } | null
}

const CENTRO_BRASIL: [number, number] = [-15, -55]

function useLazyData<T>(ativo: boolean, carregar: () => Promise<T[]>, rotulo: string): T[] {
  const [dados, setDados] = useState<T[] | null>(null)

  useEffect(() => {
    if (!ativo || dados !== null) return

    let montado = true

    carregar().then(
      (resultado) => {
        if (montado) setDados(Array.isArray(resultado) ? resultado : [])
      },
      (err) => console.error(`Erro ao carregar ${rotulo}:`, err)
    )

    return () => {
      montado = false
    }
  }, [ativo, dados, carregar, rotulo])

  return dados ?? []
}

export function MapView(props: Props) {
  const { camadas, areas } = props

  const firs = useLazyData<FirArea>(camadas.firsBrasil, getFirs, "FIRs")
  const firsMundo = useLazyData<WorldFir>(camadas.firsMundo, getWorldFirs, "FIRs do mundo")

  const rotulosFirs = useMemo(() => {
    if (!camadas.nomesFirs) return []

    const result: FirLabel[] = []

    if (camadas.firsMundo) {
      for (const fir of firsMundo) {
        const posicao = fir.rotulo ?? pontoDoRotulo(fir.poligonos)
        if (posicao) result.push({ id: fir.id, nome: fir.nome, posicao, tipo: "mundo", peso: tamanhoFir(fir.poligonos) })
      }
    }

    if (camadas.firsBrasil) {
      for (const fir of firs) {
        const id = fir.ident || fir.icaocode || fir.id
        const aneis = [[normalizeRing(fir.coords_latlon)]]
        const posicao = pontoDoRotulo(aneis)
        if (id && posicao) result.push({ id, nome: fir.nome, posicao, tipo: "brasil", peso: Infinity })
      }
    }

    return result
  }, [camadas.nomesFirs, camadas.firsMundo, camadas.firsBrasil, firsMundo, firs])

  const areasFixasVisiveis = useMemo(() => {
    const ligado = { D: camadas.areasPerigosas, P: camadas.areasProibidas, R: camadas.areasRestritas }
    return areas.fixas.filter(
      (area) =>
        (area.tipo_eac ? ligado[area.tipo_eac] : true) ||
        (props.areaSelecionada?.tipo === "FIXA" && props.areaSelecionada.chave === areaFixaKey(area))
    )
  }, [areas.fixas, camadas.areasPerigosas, camadas.areasProibidas, camadas.areasRestritas, props.areaSelecionada])

  const navaidsVisiveis = useMemo(() => {
    return props.navaids.filter((navaid) => (isNdb(navaid) ? camadas.ndb : camadas.vor))
  }, [props.navaids, camadas.vor, camadas.ndb])

  const rotasVisiveis = useMemo(() => {
    return props.rotas.filter((rota) => {
      const ligada =
        rota.status === "IMPACTADA" ? camadas.rotasImpactadas : rota.status === "CRUZA" ? camadas.rotasCruzam : camadas.rotasSemImpacto
      if (ligada) return true

      const key = rotaKey(rota)
      return (
        key === props.rotaSelecionadaKey ||
        !!props.chavesRotasAfetadasPelaArea?.has(key) ||
        !!props.chavesRotasCruzamArea?.has(key)
      )
    })
  }, [
    props.rotas,
    props.rotaSelecionadaKey,
    props.chavesRotasAfetadasPelaArea,
    props.chavesRotasCruzamArea,
    camadas.rotasImpactadas,
    camadas.rotasCruzam,
    camadas.rotasSemImpacto
  ])

  const chavesCruzadasRotaManual = useMemo(() => {
    return new Set(props.areasCruzadasRotaManual.map((area) => area.chave))
  }, [props.areasCruzadasRotaManual])

  const selecionada = props.areaSelecionada
  const areaEmFoco = useMemo(() => {
    if (!selecionada) return {}

    if (selecionada.tipo === "NOTAM") {
      return { areaNotam: areas.notams.find((area) => areaNotamKey(area) === selecionada.chave) }
    }
    if (selecionada.tipo === "MANUAL") {
      return { areaManual: areas.manuais.find((area) => areaManualKey(area) === selecionada.chave) }
    }
    return { areaFixa: areas.fixas.find((area) => areaFixaKey(area) === selecionada.chave) }
  }, [selecionada, areas])

  const rotaEmFoco = useMemo(() => {
    if (!props.rotaSelecionadaKey) return null
    return props.rotas.find((rota) => rotaKey(rota) === props.rotaSelecionadaKey)?.coords_latlon ?? null
  }, [props.rotas, props.rotaSelecionadaKey])

  const rotaManualEmFoco = !selecionada && camadas.rotaManual ? props.manualRoute?.coords_latlon ?? null : null

  const baseMap = BASE_MAPS.find((item) => item.id === props.baseMap) ?? BASE_MAPS[0]

  const areaProps = {
    selecionada,
    destacadas: chavesCruzadasRotaManual,
    onSelecionar: props.onSelecionarArea
  }

  return (
    <MapContainer
      center={CENTRO_BRASIL}
      zoom={5}
      maxZoom={12}
      maxBounds={[
        [-85, -180],
        [85, 180]
      ]}
      maxBoundsViscosity={1.0}
      style={{ width: "100%", height: "100%" }}
      preferCanvas
    >
      <ResizeAwareMap />
      <MapClickHandler onClear={props.onLimparSelecoes} />
      <FitToSelection {...areaEmFoco} rota={rotaEmFoco ?? rotaManualEmFoco} />

      <TileLayer
        key={baseMap.id}
        attribution={baseMap.attribution}
        url={baseMap.url}
        maxNativeZoom={baseMap.maxNativeZoom}
      />

      {props.tempo ? <WeatherLayer {...props.tempo} /> : null}

      <StackProvider>
        {camadas.firsMundo && <WorldFirsLayer firs={firsMundo} />}
        {camadas.firsBrasil && <BrazilFirsLayer firs={firs} />}
        {rotulosFirs.length > 0 && <FirLabelsLayer labels={rotulosFirs} />}

        {areasFixasVisiveis.length > 0 && <FixedAreasLayer areas={areasFixasVisiveis} {...areaProps} />}
        {camadas.areasNotam && <NotamAreasLayer areas={props.notamsVisiveis} {...areaProps} />}
        {camadas.areasManuais && <ManualAreasLayer areas={areas.manuais} {...areaProps} />}
        {camadas.areasOperacionais && <OperationalAreasLayer areas={props.areasOperacionais} />}

        {camadas.aeroviasAlta && <AirwaysLayer aerovias={props.aeroviasAlta} cor={COR_AEROVIA_ALTA} />}
        {camadas.aeroviasBaixa && <AirwaysLayer aerovias={props.aeroviasBaixa} cor={COR_AEROVIA_BAIXA} />}
        {camadas.aeroviasUruguai && <AirwaysLayer aerovias={props.aeroviasUruguai} cor={COR_AEROVIA_URUGUAI} />}

        {camadas.aeroportos && <AirportsLayer aeroportos={props.aeroportos} />}
        {camadas.waypoints && <WaypointsLayer waypoints={props.waypoints} />}
        {navaidsVisiveis.length > 0 && <NavaidsLayer navaids={navaidsVisiveis} />}

        <RplRoutesLayer
          rotas={rotasVisiveis}
          rotaSelecionadaKey={props.rotaSelecionadaKey}
          chavesAfetadasPelaArea={props.chavesRotasAfetadasPelaArea}
          chavesCruzamArea={props.chavesRotasCruzamArea}
          onSelecionarRota={props.onSelecionarRota}
        />

        {camadas.rotaManual && props.manualRoute && (
          <ManualRouteLayer rota={props.manualRoute} areasCruzadas={props.areasCruzadasRotaManual} />
        )}

        <StackedGroup order={STACK.planejador}>{props.children}</StackedGroup>
      </StackProvider>
    </MapContainer>
  )
}
