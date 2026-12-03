import type {
  AreaOperacional,
  AreaTemporaria,
  AreaNotamCsv,
  BootstrapResponse,
  LatLon,
  RotaAnalisada,
  RotaPeriodo,
  Airport,
  AeroviaLinha
} from "../types"

export type NotamReadState = {
  sourceId: string
  numeroNotam: string
  fir?: string | null
  lido: boolean
  updatedAt?: string
}

export type FirArea = {
  id: string
  ident: string
  nome: string
  icaocode: string
  relatedfir: string
  tipo: string
  coords_latlon: LatLon[]
  fonte?: "DECEA" | "VATSpy"
}

export type WorldFir = {
  id: string
  nome: string
  pais: string
  poligonos: LatLon[][][]
  rotulo?: LatLon | null
}

export type Waypoint = {
  ident: string
  latitude: number
  longitude: number
}

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8000"

export const urlDaApi = (caminho: string) => `${API_URL}${caminho}`

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${API_URL}${path}`

  const response = await fetch(url, {
    headers: {
      "Content-Type": "application/json"
    },
    ...init
  })

  if (!response.ok) {
    const text = await response.text()
    throw new Error(mensagemDeErro(text) || `Erro HTTP ${response.status}`)
  }

  if (response.status === 204) return undefined as T

  return response.json() as Promise<T>
}

function mensagemDeErro(texto: string): string {
  try {
    const corpo = JSON.parse(texto)
    const msg = Array.isArray(corpo?.message) ? corpo.message.join("; ") : corpo?.message
    return typeof msg === "string" ? msg : texto
  } catch {
    return texto
  }
}

export async function listarAreasManuais(): Promise<AreaTemporaria[]> {
  const lista = await request<Array<AreaTemporaria & { coords_latlon: LatLon[] }>>("/api/manual-areas")
  return Array.isArray(lista) ? lista : []
}

export async function criarAreasManuais(
  areas: { nome: string; coords: LatLon[]; origem: "MANUAL" | "KML" }[]
): Promise<AreaTemporaria[]> {
  return request<AreaTemporaria[]>("/api/manual-areas", { method: "POST", body: JSON.stringify({ areas }) })
}

export async function ativarAreaManual(id: string, ativa: boolean): Promise<AreaTemporaria> {
  return request<AreaTemporaria>(`/api/manual-areas/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ ativa })
  })
}

export async function apagarAreaManual(id: string): Promise<void> {
  await request<void>(`/api/manual-areas/${encodeURIComponent(id)}`, { method: "DELETE" })
}

export async function listarAreasOperacionais(): Promise<AreaOperacional[]> {
  const lista = await request<AreaOperacional[]>("/api/operational-areas")
  return Array.isArray(lista) ? lista : []
}

export async function criarAreaOperacional(area: {
  nome: string
  coords: LatLon[]
  observacao?: string
}): Promise<AreaOperacional> {
  const [criada] = await request<AreaOperacional[]>("/api/operational-areas", {
    method: "POST",
    body: JSON.stringify({ areas: [area] })
  })
  return criada
}

export async function apagarAreaOperacional(id: string): Promise<void> {
  await request<void>(`/api/operational-areas/${encodeURIComponent(id)}`, { method: "DELETE" })
}

export async function apagarTodasAreasManuais(): Promise<void> {
  await request<{ removidas: number }>("/api/manual-areas", { method: "DELETE" })
}

function dmsParaDecimal(g: string, m: string, s: string, h: string): number {
  const valor = Number(g) + Number(m) / 60 + Number(s) / 3600
  return h === "S" || h === "W" ? -valor : valor
}

function parseCompactToken(token: string): LatLon | null {
  const t = token.toUpperCase().replace(/\s+/g, "").replace("/", "")
  const match = t.match(
    /^(\d{2})(\d{2})(\d{2}(?:\.\d+)?)([NS])(\d{3})(\d{2})(\d{2}(?:\.\d+)?)([EW])$/
  )

  if (!match) return null

  const lat = dmsParaDecimal(match[1], match[2], match[3], match[4])
  const lon = dmsParaDecimal(match[5], match[6], match[7], match[8])

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null

  return [lat, lon]
}

function normalizeCoords(coords: unknown): LatLon[] {
  if (!Array.isArray(coords)) return []

  const normalized = coords
    .map((point) => {
      if (!Array.isArray(point) || point.length < 2) return null

      const lat = Number(point[0])
      const lon = Number(point[1])

      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null

      return [lat, lon] as LatLon
    })
    .filter(Boolean) as LatLon[]

  if (normalized.length >= 3) {
    const first = normalized[0]
    const last = normalized[normalized.length - 1]

    if (first[0] !== last[0] || first[1] !== last[1]) {
      normalized.push(first)
    }
  }

  return normalized
}

function normalizeLineCoords(coords: unknown): LatLon[] {
  if (!Array.isArray(coords)) return []

  return coords
    .map((point) => {
      if (!Array.isArray(point) || point.length < 2) return null

      const lat = Number(point[0])
      const lon = Number(point[1])

      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null

      return [lat, lon] as LatLon
    })
    .filter(Boolean) as LatLon[]
}

function normalizeCenter(center: unknown): LatLon | null {
  if (!Array.isArray(center) || center.length < 2) return null

  const lat = Number(center[0])
  const lon = Number(center[1])

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null

  return [lat, lon]
}

function normalizeNotam(notam: any): AreaNotamCsv | null {
  const qLine = String(
    notam?.q_line ??
      notam?.qcode ??
      notam?.cod ??
      ""
  )
    .trim()
    .toUpperCase()

  if (qLine === "QAFTT") {
    return null
  }

  const coordsFromPayload = normalizeCoords(notam?.coords_latlon)
  const centerFromPayload = normalizeCenter(notam?.center)
  const radiusFromPayload = Number(notam?.radius_m)
  const geometryType = String(notam?.geometry_type ?? "").trim().toUpperCase()
  const sourceId = String(notam?.source_id ?? notam?.sourceId ?? notam?.id ?? "").trim()
  const lowerLimit = String(notam?.f ?? "").trim()
  const upperLimit = String(notam?.g ?? "").trim()

  const base = {
    nome:
      notam?.nome ??
      notam?.number ??
      notam?.numero_notam ??
      notam?.id ??
      "NOTAM",
    numero_notam:
      String(
        notam?.numero_notam ??
        notam?.number ??
        notam?.n ??
        ""
      ).trim().toUpperCase(),
    fir_match:
      String(
        notam?.fir_match ??
        notam?.fir ??
        notam?.location ??
        notam?.loc ??
        ""
      ).trim().toUpperCase(),
    area_type:
      String(
        notam?.area_type ??
        notam?.qcode ??
        notam?.cod ??
        ""
      ).trim().toUpperCase(),
    valid_from:
      String(
        notam?.valid_from ??
        notam?.validFromRaw ??
        notam?.validFrom ??
        notam?.b ??
        ""
      ).trim(),
    valid_to:
      String(
        notam?.valid_to ??
        notam?.validToRaw ??
        notam?.validTo ??
        notam?.c ??
        ""
      ).trim(),
    q_line: qLine,
    texto_notam:
      String(
        notam?.texto_notam ??
        notam?.textE ??
        notam?.text ??
        notam?.e ??
        ""
      ),
    f: lowerLimit,
    g: upperLimit,
    d: String(notam?.d ?? "").trim(),
    source_id: sourceId,
    lido: Boolean(notam?.lido),
    duplicatas: Array.isArray(notam?.duplicatas) ? notam.duplicatas.map(String) : [],
    area_aip: notam?.area_aip ? String(notam.area_aip) : null,
    historico: notam?.historico === true ? true : undefined,
    visto_ate: notam?.visto_ate ? String(notam.visto_ate) : undefined,
    fonte: (notam?.fonte === "FAA" ? "FAA" : "AISWEB") as AreaNotamCsv["fonte"]
  }

  if (geometryType === "POLYGON" && coordsFromPayload.length >= 4) {
    return {
      ...base,
      coords_latlon: coordsFromPayload,
      geometry_type: "POLYGON",
      center: null,
      radius_m: null
    }
  }

  if (
    geometryType === "CIRCLE" &&
    centerFromPayload &&
    Number.isFinite(radiusFromPayload) &&
    radiusFromPayload > 0 &&
    coordsFromPayload.length < 4
  ) {
    return {
      ...base,
      coords_latlon: [],
      geometry_type: "CIRCLE",
      center: centerFromPayload,
      radius_m: radiusFromPayload
    }
  }

  if (coordsFromPayload.length >= 4) {
    return {
      ...base,
      coords_latlon: coordsFromPayload,
      geometry_type: "POLYGON",
      center: null,
      radius_m: null
    }
  }

  if (
    centerFromPayload &&
    Number.isFinite(radiusFromPayload) &&
    radiusFromPayload > 0
  ) {
    return {
      ...base,
      coords_latlon: [],
      geometry_type: "CIRCLE",
      center: centerFromPayload,
      radius_m: radiusFromPayload
    }
  }

  return null
}

function flattenGroupedNotams(payload: any): any[] {
  if (Array.isArray(payload)) {
    return payload
  }

  if (!payload || typeof payload !== "object") {
    return []
  }

  const result: any[] = []

  for (const [fir, areas] of Object.entries(payload)) {
    if (!Array.isArray(areas)) continue

    for (const area of areas) {
      result.push({
        ...area,
        fir_match: area?.fir_match ?? fir
      })
    }
  }

  return result
}

function normalizeAerovia(aerovia: any): AeroviaLinha {
  const coords = normalizeLineCoords(aerovia?.coords_latlon)

  return {
    nome: String(aerovia?.nome ?? "AEROVIA"),
    coords_latlon: coords
  }
}

function normalizeAeroporto(aeroporto: any): Airport {
  return {
    icao: String(aeroporto?.icao ?? "").toUpperCase(),
    latitude: Number(aeroporto?.latitude ?? 0),
    longitude: Number(aeroporto?.longitude ?? 0)
  }
}

function normalizePeriodo(periodo: any): RotaPeriodo | null {
  if (!periodo || typeof periodo !== "object") return null

  const data = (valor: unknown) => (typeof valor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(valor) ? valor : null)
  const dias = Array.isArray(periodo.dias)
    ? periodo.dias.map(Number).filter((dia: number) => dia >= 1 && dia <= 7)
    : []

  return { inicio: data(periodo.inicio), fim: data(periodo.fim), dias }
}

function normalizeRpl(rota: any): RotaAnalisada {
  const coords = normalizeLineCoords(rota?.coords_latlon)
  const estimadosPayload = Array.isArray(rota?.estimados) ? rota.estimados : []

  const estimados = estimadosPayload
    .map((point: any) => {
      const latitude = Number(point?.latitude)
      const longitude = Number(point?.longitude)

      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        return null
      }

      if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
        return null
      }

      return {
        ident: String(point?.ident ?? "").trim().toUpperCase(),
        latitude,
        longitude,
        distancia_acumulada_nm: Number(point?.distancia_acumulada_nm ?? 0),
        tempo_acumulado_min: Number(point?.tempo_acumulado_min ?? 0),
        estimado: String(point?.estimado ?? "").trim()
      }
    })
    .filter(Boolean)

  return {
    ident: rota?.ident ?? "",
    tipo_anv: rota?.tipo_anv ?? "",
    nivel_voo: rota?.nivel_voo ?? "",
    origem: rota?.origem ?? "",
    destino: rota?.destino ?? "",
    eobt: rota?.eobt ?? "",
    eet: rota?.eet ?? "",
    eta: rota?.eta ?? "",
    rota_texto: rota?.rota_texto ?? "",
    linha_original: rota?.linha_original ?? "",
    coords_latlon: coords,
    estimados,
    periodo: normalizePeriodo(rota?.periodo),
    nivel_ft: Number.isFinite(Number(rota?.nivel_ft)) && rota?.nivel_ft !== null ? Number(rota.nivel_ft) : null,
    duracao_min: Number(rota?.duracao_min) || 0,
    impactos_temporarias: [],
    impactos_fixas: [],
    impactada: false,
    impactada_fixa: false,
    impactada_temporaria: false,
    tipo_impacto: "NENHUM"
  } as RotaAnalisada
}

function normalizeFir(item: any): FirArea | null {
  const coords = normalizeCoords(item?.coords_latlon)

  if (coords.length < 3) {
    return null
  }

  return {
    id: String(item?.id ?? "").trim(),
    ident: String(item?.ident ?? "").trim(),
    nome: String(item?.nome ?? item?.ident ?? item?.icaocode ?? "FIR").trim(),
    icaocode: String(item?.icaocode ?? "").trim().toUpperCase(),
    relatedfir: String(item?.relatedfir ?? "").trim().toUpperCase(),
    tipo: String(item?.tipo ?? "").trim(),
    coords_latlon: coords
  }
}

function toBootstrapResponse(
  aeroviasAlta: any[],
  aeroviasBaixa: any[],
  aeroviasUruguay: any[],
  aeroportos: any[],
  rotasRpl: any[]
): BootstrapResponse {
  const normalizedAlta: AeroviaLinha[] = Array.isArray(aeroviasAlta)
    ? aeroviasAlta.map(normalizeAerovia)
    : []

  const normalizedBaixa: AeroviaLinha[] = Array.isArray(aeroviasBaixa)
    ? aeroviasBaixa.map(normalizeAerovia)
    : []

  const normalizedUruguay: AeroviaLinha[] = Array.isArray(aeroviasUruguay)
    ? aeroviasUruguay.map(normalizeAerovia)
    : []

  const normalizedAeroportos: Airport[] = Array.isArray(aeroportos)
    ? aeroportos.map(normalizeAeroporto)
    : []

  const normalizedRpl: RotaAnalisada[] = Array.isArray(rotasRpl)
    ? rotasRpl.map(normalizeRpl).filter((rota) => rota.coords_latlon.length >= 2)
    : []

  return {
    aeroportos: normalizedAeroportos,
    waypoints: [],
    areas_fixas: [],
    areas_notam_csv: [],
    areas_temporarias: [],
    rotas_analisadas: normalizedRpl,
    aerovias_alta: normalizedAlta,
    aerovias_baixa: normalizedBaixa,
    aerovias_uruguay: normalizedUruguay,
    impactos_aerovias: []
  }
}

async function loadNotams(includeRead = true, parte?: ParteNotams): Promise<any> {
  const qs = new URLSearchParams({ includeRead: includeRead ? "true" : "false" })
  if (parte?.fonte) qs.set("fonte", parte.fonte)
  if (parte?.regioes) qs.set("regioes", parte.regioes)
  return request<any>(`/api/notams/areas?${qs}`)
}

export type ParteNotams = { fonte: "AISWEB" | "FAA"; regioes?: string }

export const PARTES_NOTAMS: ParteNotams[] = [
  { fonte: "AISWEB" },
  { fonte: "FAA", regioes: "S" },
  { fonte: "FAA", regioes: "K,C,P" },
  { fonte: "FAA", regioes: "M,T" },
  { fonte: "FAA", regioes: "E,L,B" },
  { fonte: "FAA", regioes: "U" },
  { fonte: "FAA", regioes: "O,V,W" },
  { fonte: "FAA", regioes: "R,Z" },
  { fonte: "FAA", regioes: "D,F,G,H" },
  { fonte: "FAA", regioes: "Y,N,A,I,J,Q,X" }
]

async function loadAeroviasAlta(): Promise<any[]> {
  const data = await request<any[]>("/api/notams/aerovias/alta")
  return Array.isArray(data) ? data : []
}

async function loadAeroviasBaixa(): Promise<any[]> {
  const data = await request<any[]>("/api/notams/aerovias/baixa")
  return Array.isArray(data) ? data : []
}

async function loadAeroviasUruguay(): Promise<any[]> {
  return []
}

async function loadAeroportos(): Promise<any[]> {
  const data = await request<any[]>("/api/notams/aeroportos")
  return Array.isArray(data) ? data : []
}

async function loadRpl(navSource?: string | null): Promise<any[]> {
  const query = navSource ? `?source=${encodeURIComponent(navSource)}` : ""
  const data = await request<any[]>(`/api/notams/rpl${query}`)
  return Array.isArray(data) ? data : []
}

export async function getFirs(): Promise<FirArea[]> {
  const data = await request<FirArea[]>("/api/firs")
  if (!Array.isArray(data)) return []
  return data
}

export async function getWorldFirs(): Promise<WorldFir[]> {
  const data = await request<WorldFir[]>("/api/firs/world")
  if (!Array.isArray(data)) return []
  return data
}

export async function getBootstrap(navSource?: string | null): Promise<BootstrapResponse> {
  const [aeroviasAlta, aeroviasBaixa, aeroviasUruguay, aeroportos, rotasRpl] =
    await Promise.all([
      loadAeroviasAlta(),
      loadAeroviasBaixa(),
      loadAeroviasUruguay(),
      loadAeroportos(),
      loadRpl(navSource)
    ])

  return toBootstrapResponse(
    aeroviasAlta,
    aeroviasBaixa,
    aeroviasUruguay,
    aeroportos,
    rotasRpl
  )
}

export async function getApiRoot(): Promise<any> {
  return request("/api")
}

export async function getNotamAreas(parte?: ParteNotams): Promise<AreaNotamCsv[]> {
  return flattenGroupedNotams(await loadNotams(true, parte))
    .map(normalizeNotam)
    .filter(Boolean) as AreaNotamCsv[]
}

export async function getNotamsHealth(): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>("/api/notams/health")
}

export async function getNotamReadStates(fir?: string): Promise<NotamReadState[]> {
  const qs = fir ? `?fir=${encodeURIComponent(fir)}` : ""
  return request<NotamReadState[]>(`/api/notams/read-state${qs}`)
}

export async function setNotamReadState(payload: {
  sourceId: string
  numeroNotam: string
  fir?: string
  lido: boolean
}): Promise<NotamReadState> {
  return request<NotamReadState>("/api/notams/read-state", {
    method: "PATCH",
    body: JSON.stringify(payload)
  })
}

export function formatarHora(value?: string | null): string {
  const v = String(value ?? "").trim()
  if (!/^\d{4}$/.test(v)) return v || "-"
  return `${v.slice(0, 2)}:${v.slice(2, 4)}`
}

export function formatarDuracaoMin(minutos: number): string {
  if (!Number.isFinite(minutos) || minutos < 0) return "-"
  const hh = Math.floor(minutos / 60)
  const mm = Math.round(minutos % 60)
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`
}

export function buildAreaLabel(area: AreaTemporaria): string {
  return `${area.nome} (${area.coords_latlon.length} pts)`
}

export function parseCoordsInput(input: string): LatLon[] {
  const matches = String(input ?? "").match(/\d{6}(?:\.\d+)?[NS]\/?\d{7}(?:\.\d+)?[EW]/gi)

  if (!matches || matches.length < 3) {
    throw new Error(
      "Coordenadas inválidas. Use ao menos 3 pontos no formato 253231.67S/0542325.98W"
    )
  }

  const coords = matches
    .map(parseCompactToken)
    .filter(Boolean) as LatLon[]

  if (coords.length < 3) {
    throw new Error("Coordenadas inválidas")
  }

  const first = coords[0]
  const last = coords[coords.length - 1]

  if (first[0] !== last[0] || first[1] !== last[1]) {
    coords.push(first)
  }

  return coords
}

async function uploadFile<T>(path: string, file: File): Promise<T> {
  const body = new FormData()
  body.append("file", file)

  const response = await fetch(`${API_URL}${path}`, {
    method: "POST",
    body
  })

  if (!response.ok) {
    const text = await response.text()
    let message = text
    try {
      message = JSON.parse(text)?.message ?? text
    } catch {
    }
    throw new Error(message || `Erro HTTP ${response.status}`)
  }

  return response.json() as Promise<T>
}

export async function importKmlAreas(file: File): Promise<AreaTemporaria[]> {
  const data = await uploadFile<AreaTemporaria[]>("/api/kml/areas", file)
  return Array.isArray(data) ? data : []
}

export type RplImportResult = {
  importId: string
  filename: string
  totalLines: number
  imported: number
  ignored: number
}

export async function importRplXlsx(file: File): Promise<RplImportResult> {
  return uploadFile<RplImportResult>("/api/notams/rpl/import", file)
}

export async function getWaypoints(): Promise<Waypoint[]> {
  const data = await request<Waypoint[]>("/api/notams/waypoints")
  return Array.isArray(data) ? data : []
}

export type ManualRouteSegment = {
  type: "DCT" | "AIRWAY" | "SID" | "STAR"
  from: string
  to: string
  airway?: string
  coords_latlon: LatLon[]
}

export type ManualRouteEstimate = {
  ident: string
  latitude: number
  longitude: number
  distancia_acumulada_nm: number
  tempo_decorrido_min: number
  horario_zulu: string
  dias_adicionais: number
}

export type ManualRouteResponse = {
  origem: string
  destino: string
  rota: string
  coords_latlon: LatLon[]
  pontos_resolvidos: string[]
  segmentos: ManualRouteSegment[]
  distancia_total_nm: number
  estimativas?: ManualRouteEstimate[]
  desvio?: ManualRouteDetour
  procedimentos?: ManualRouteProcedures
}

export type ManualRouteProcedure = { nome: string; transicao: string; pista: string | null; pontos: string[] }

export type ManualRouteProcedures = {
  sid: ManualRouteProcedure | null
  star: ManualRouteProcedure | null
  avisos: string[]
}

export type ManualRouteDetour = {
  trechos: { de: string; para: string; rota: string; areas: string[] }[]
  avisos: string[]
  coords_originais: LatLon[]
  distancia_original_nm: number
}

export async function postManualRoute(payload: {
  origem: string
  destino: string
  rota: string
  horario_decolagem?: string
  velocidade_media_kt?: number
  source?: string | null
  desviar?: boolean
  desviar_de?: ("NOTAM" | "MANUAL")[]
  avoid_notam_ids?: string[]
  pista_saida?: string | null
  pista_chegada?: string | null
  sid?: string | null
  star?: string | null
}): Promise<ManualRouteResponse> {
  return request<ManualRouteResponse>("/api/notams/manual-route", {
    method: "POST",
    body: JSON.stringify(payload)
  })
}

export type NavaidType =
  | "VOR"
  | "DVOR"
  | "VOR_DME"
  | "DVOR_DME"
  | "NDB"

export type Navaid = {
  ident: string
  latitude: number
  longitude: number
  type: NavaidType
  name?: string
  frequency?: string
}

export async function getNavaids(): Promise<Navaid[]> {
  const data = await request<Navaid[]>("/api/notams/navaids")
  return Array.isArray(data) ? data : []
}
export type FirInfoItem = { titulo: string; texto: string; destaque?: boolean }

export type FirInfo = {
  ident: string
  nome?: string
  pais?: string
  fonte?: string
  atualizado_em?: string
  itens: FirInfoItem[]
}

export type FirNaRota = {
  ordem: number
  ident: string
  nome: string
  pais: string
  fonte: "DECEA" | "VATSpy"
  entrada_nm: number
  saida_nm: number
  distancia_nm: number
  entrada: LatLon
  saida: LatLon
  horario_entrada?: string
  horario_saida?: string
  dias_entrada?: number
  info: FirInfo | null
}

export type FirsDaRota = {
  distancia_total_nm: number
  sem_fir_nm: number
  firs: FirNaRota[]
}

export async function postFirsDaRota(
  payload: { coords: LatLon[]; horario_decolagem?: string; velocidade_media_kt?: number },
  signal?: AbortSignal
): Promise<FirsDaRota> {
  return request<FirsDaRota>("/api/firs/route", {
    method: "POST",
    body: JSON.stringify(payload),
    signal
  })
}

export type NotamComment = {
  id: string
  numero_notam: string
  autor: string
  texto: string
  criado_em: string
}

export async function listarComentarios(): Promise<NotamComment[]> {
  return request<NotamComment[]>("/api/notam-comments")
}

export async function criarComentario(payload: { numero_notam: string; autor: string; texto: string }): Promise<NotamComment> {
  return request<NotamComment>("/api/notam-comments", { method: "POST", body: JSON.stringify(payload) })
}

export async function apagarComentario(id: string): Promise<void> {
  await request<void>(`/api/notam-comments/${encodeURIComponent(id)}`, { method: "DELETE" })
}

export async function getNotamHistory(de: string, ate = de): Promise<AreaNotamCsv[]> {
  const qs = new URLSearchParams({ de, ate })
  return flattenGroupedNotams(await request<any>(`/api/notams/history?${qs}`))
    .map(normalizeNotam)
    .filter(Boolean) as AreaNotamCsv[]
}

export type StatusRplAuto = {
  pasta: string | null
  url: boolean
  ultima_importacao: { arquivo: string; voos: number; em: string } | null
}

export async function getStatusRplAuto(): Promise<StatusRplAuto> {
  return request<StatusRplAuto>("/api/rpl-auto")
}

export type StatusTempo = {
  configurado: boolean
  campos: string[]
  zoom_max: number
  atualizar: boolean
  congelado: Record<string, string | null>
  limites: { segundo: number; hora: number; dia: number }
  uso: { hora: number; dia: number }
  pausado_ate: string | null
  motivo_pausa: string | null
  cache: { arquivos: number; mb: number }
}

export async function getStatusTempo(): Promise<StatusTempo> {
  return request<StatusTempo>("/api/weather/status")
}
