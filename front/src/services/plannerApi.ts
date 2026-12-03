const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8000"

export type AirwayLevel = "H" | "L"

export type NavSource = {
  id: string
  label: string
  description: string
  available: boolean
  default: boolean
  cycle: string | null
  built_at: string | null
  nodes: number
  edges: number
  airports: number
  procedures: number
}

export type Altitude = { ft: number; desc: string }

export type RoutePoint = {
  id: number | null
  ident: string
  lat: number
  lon: number
  kind: string
  altitude?: Altitude | null
}

export type PointRef = {
  id?: number | null
  ident?: string
  lat?: number
  lon?: number
}

export type RouteLeg = { airway: string; km: number }

export type Procedure = {
  key: string
  name: string
  transition: string
  label: string
  runway_transitions: string[]
}

export type RouteIn = {
  source: string | null
  origin: string
  destination: string
  runway_dep?: string | null
  runway_arr?: string | null
  sid?: string | null
  star?: string | null
  avoid_notams?: boolean
  avoid_kinds?: ("NOTAM" | "MANUAL")[]
  avoid_firs?: string[]
  avoid_notam_ids?: string[]
  level?: AirwayLevel | null
  edited?: { path: PointRef[]; fallback: [number, number] } | null
  via?: { lat: number; lon: number }[]
}

export type RouteOut = {
  points: RoutePoint[]
  legs: RouteLeg[]
  km: number
  direct_km: number
  sid: (Procedure & { chain: RoutePoint[] }) | null
  star: (Procedure & { chain: RoutePoint[] }) | null
  avoidance_applied: boolean
  warnings: string[]
  avoid_zones?: { id: string; polygon: [number, number][] }[]
  via_points?: RoutePoint[]
}

export type AnnotateOut = { points: RoutePoint[]; legs: RouteLeg[]; km: number }

export type Runway = { ident: string; bearing: number; length_ft: number; elevation_ft: number }

export type Airport = { icao: string; lat: number; lon: number; procedures: number }

export type AirportDetail = Airport & { runways: Runway[] }

export type Network = {
  edges: [number, number, number, number][]
  fixes: [string, number, number][]
  truncated: boolean
}

export type Bbox = { south: number; west: number; north: number; east: number }

export class PlannerApiError extends Error {
  constructor(
    message: string,
    readonly index: number | null = null
  ) {
    super(message)
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_URL}/api/nav${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...init?.headers }
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err
    throw new PlannerApiError("API indisponível. O backend está rodando?")
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    const message = Array.isArray(body?.message) ? body.message.join("; ") : body?.message
    throw new PlannerApiError(message || `Erro HTTP ${response.status}`, body?.index ?? null)
  }
  return response.json() as Promise<T>
}

function qs(params: Record<string, string | number | boolean | null | undefined>) {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== "") search.set(key, String(value))
  }
  return search.toString()
}

export const plannerApi = {
  sources: () => request<NavSource[]>("/sources"),

  searchAirports: (source: string | null, q: string, limit = 8) =>
    request<Airport[]>(`/airports?${qs({ q, limit, source })}`),

  airport: (source: string | null, icao: string) =>
    request<AirportDetail>(`/airports/${encodeURIComponent(icao)}?${qs({ source })}`),

  procedures: (source: string | null, icao: string, kind: "SID" | "STAR", runway?: string | null) =>
    request<Procedure[]>(`/airports/${encodeURIComponent(icao)}/procedures?${qs({ kind, source, runway })}`),

  network: (source: string | null, bbox: Bbox, fixes: boolean, level: AirwayLevel | null, signal?: AbortSignal) =>
    request<Network>(`/network?${qs({ ...bbox, fixes, level, source })}`, { signal }),

  route: (body: RouteIn) => request<RouteOut>("/route", { method: "POST", body: JSON.stringify(body) }),

  annotate: (source: string | null, points: PointRef[], level: AirwayLevel | null, avoidFirs: string[]) =>
    request<AnnotateOut>("/route/annotate", {
      method: "POST",
      body: JSON.stringify({ source, points, level, avoid_firs: avoidFirs })
    })
}
