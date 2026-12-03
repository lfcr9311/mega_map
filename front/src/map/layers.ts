import {
  COR_AEROPORTO,
  COR_AEROVIA_ALTA,
  COR_AEROVIA_BAIXA,
  COR_AEROVIA_URUGUAI,
  COR_AREA_DANGER,
  COR_AREA_MANUAL,
  COR_AREA_OPERACIONAL,
  COR_AREA_PROHIBITED,
  COR_AREA_RESTRICTED,
  COR_FIR,
  COR_FIR_MUNDO,
  COR_NDB,
  COR_NOTAM,
  COR_NOTAM_ALTO,
  COR_NOTAM_LIDO,
  COR_ROTA_BASE,
  COR_ROTA_CRUZA,
  COR_ROTA_IMPACTADA,
  COR_ROTA_MANUAL,
  COR_VOR,
  COR_WAYPOINT
} from "./colors"

export type LayerId =
  | "rotasImpactadas"
  | "rotasCruzam"
  | "rotasSemImpacto"
  | "rotaManual"
  | "areasNotam"
  | "areasManuais"
  | "areasOperacionais"
  | "areasPerigosas"
  | "areasProibidas"
  | "areasRestritas"
  | "firsBrasil"
  | "firsMundo"
  | "nomesFirs"
  | "aeroviasAlta"
  | "aeroviasBaixa"
  | "aeroviasUruguai"
  | "malhaFonte"
  | "nomesFixos"
  | "aeroportos"
  | "waypoints"
  | "vor"
  | "ndb"
  | "tempo"

export type LayerVisibility = Record<LayerId, boolean>

export type BaseMapId = "escuro" | "claro" | "osm"

export type Swatch = { cor: string; rotulo?: string }

export type LayerDef = {
  id: LayerId
  rotulo: string
  forma: "linha" | "tracejado" | "area" | "ponto" | "texto"
  cores: Swatch[]
  padrao: boolean
  dica?: string
}

export const LAYER_GROUPS: { titulo: string; camadas: LayerDef[] }[] = [
  {
    titulo: "Rotas",
    camadas: [
      { id: "rotasImpactadas", rotulo: "RPL impactadas por NOTAM", forma: "linha", cores: [{ cor: COR_ROTA_IMPACTADA }], padrao: true },
      { id: "rotasCruzam", rotulo: "RPL que cruzam NOTAM sem impacto", forma: "tracejado", cores: [{ cor: COR_ROTA_CRUZA }], padrao: true, dica: "fora da altitude ou do horário" },
      { id: "rotasSemImpacto", rotulo: "RPL que não cruzam NOTAM", forma: "linha", cores: [{ cor: COR_ROTA_BASE }], padrao: false },
      { id: "rotaManual", rotulo: "Rota manual", forma: "linha", cores: [{ cor: COR_ROTA_MANUAL }], padrao: true }
    ]
  },
  {
    titulo: "Áreas",
    camadas: [
      {
        id: "areasNotam",
        rotulo: "NOTAM",
        forma: "area",
        cores: [
          { cor: COR_NOTAM, rotulo: "até 10.000 ft" },
          { cor: COR_NOTAM_ALTO, rotulo: "acima de 10.000 ft" },
          { cor: COR_NOTAM_LIDO, rotulo: "lido" }
        ],
        padrao: true
      },
      { id: "areasOperacionais", rotulo: "Operacionais", forma: "area", cores: [{ cor: COR_AREA_OPERACIONAL }], padrao: true, dica: "as rotas desviam" },
      { id: "areasManuais", rotulo: "Manuais e KML", forma: "area", cores: [{ cor: COR_AREA_MANUAL }], padrao: true, dica: "as rotas desviam" },
      { id: "areasPerigosas", rotulo: "Perigosas (D)", forma: "area", cores: [{ cor: COR_AREA_DANGER }], padrao: false, dica: "permanente" },
      { id: "areasProibidas", rotulo: "Proibidas (P)", forma: "area", cores: [{ cor: COR_AREA_PROHIBITED }], padrao: true, dica: "permanente" },
      { id: "areasRestritas", rotulo: "Restritas (R)", forma: "area", cores: [{ cor: COR_AREA_RESTRICTED }], padrao: false, dica: "permanente" }
    ]
  },
  {
    titulo: "Espaço aéreo",
    camadas: [
      { id: "firsBrasil", rotulo: "FIRs do Brasil", forma: "area", cores: [{ cor: COR_FIR }], padrao: true },
      { id: "firsMundo", rotulo: "FIRs do mundo", forma: "area", cores: [{ cor: COR_FIR_MUNDO }], padrao: true, dica: "VATSpy, não oficial" },
      { id: "nomesFirs", rotulo: "Nomes das FIRs", forma: "texto", cores: [{ cor: COR_FIR_MUNDO }], padrao: true, dica: "nome completo a partir do zoom 6" },
      { id: "aeroviasAlta", rotulo: "Aerovias altas", forma: "linha", cores: [{ cor: COR_AEROVIA_ALTA }], padrao: false },
      { id: "aeroviasBaixa", rotulo: "Aerovias baixas", forma: "linha", cores: [{ cor: COR_AEROVIA_BAIXA }], padrao: false },
      { id: "aeroviasUruguai", rotulo: "Aerovias do Uruguai", forma: "linha", cores: [{ cor: COR_AEROVIA_URUGUAI }], padrao: false },
      { id: "malhaFonte", rotulo: "Malha da fonte", forma: "linha", cores: [{ cor: "#475569" }], padrao: false, dica: "a partir do zoom 5" },
      { id: "nomesFixos", rotulo: "Nomes dos fixos", forma: "ponto", cores: [{ cor: "#475569" }], padrao: false, dica: "a partir do zoom 7" }
    ]
  },
  {
    titulo: "Pontos",
    camadas: [
      { id: "aeroportos", rotulo: "Aeroportos", forma: "ponto", cores: [{ cor: COR_AEROPORTO }], padrao: true },
      { id: "waypoints", rotulo: "Waypoints", forma: "ponto", cores: [{ cor: COR_WAYPOINT }], padrao: false },
      { id: "vor", rotulo: "VOR", forma: "ponto", cores: [{ cor: COR_VOR }], padrao: false },
      { id: "ndb", rotulo: "NDB", forma: "ponto", cores: [{ cor: COR_NDB }], padrao: false }
    ]
  },
  {
    titulo: "Tempo",
    camadas: [
      {
        id: "tempo",
        rotulo: "Mapa meteorológico (Tomorrow.io)",
        forma: "area",
        cores: [{ cor: "#38bdf8" }],
        padrao: false,
        dica: "usa a cota diária da API"
      }
    ]
  }
]

export const BASE_MAPS: { id: BaseMapId; rotulo: string; url: string; attribution: string; maxNativeZoom: number }[] = [
  {
    id: "escuro",
    rotulo: "Escuro",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
    attribution: "Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors",
    maxNativeZoom: 16
  },
  {
    id: "claro",
    rotulo: "Claro",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
    attribution: "Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors",
    maxNativeZoom: 16
  },
  {
    id: "osm",
    rotulo: "OpenStreetMap",
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "&copy; OpenStreetMap contributors",
    maxNativeZoom: 19
  }
]

export function defaultLayerVisibility(): LayerVisibility {
  const result = {} as LayerVisibility
  for (const grupo of LAYER_GROUPS) {
    for (const camada of grupo.camadas) result[camada.id] = camada.padrao
  }
  return result
}

export const STACK = {
  firs: 10,
  areasFixas: 30,
  areasNotam: 40,
  areasManuais: 50,
  areasOperacionais: 55,
  aerovias: 60,
  pontos: 70,
  rotas: 80,
  rotaManual: 90,
  planejador: 100
} as const
