import { useCallback, useEffect, useRef, useState } from "react"
import {
  plannerApi,
  type Altitude,
  type AirwayLevel,
  type AnnotateOut,
  type PointRef,
  type Procedure,
  type RouteLeg,
  type RoutePoint,
  type Runway
} from "../services/plannerApi"

export type RouteState = {
  origin: string
  destination: string
  runwayDep: string | null
  runwayArr: string | null
  sid: string | null
  star: string | null
  level: AirwayLevel | null
  avoidFirs: string[]
  points: RoutePoint[]
  legs: RouteLeg[]
  km: number
  directKm: number
  sidChain: RoutePoint[]
  starChain: RoutePoint[]
  dct: Set<string>
  edited: boolean
  altitudes: Map<number, Altitude>
  avoidZones: { id: string; polygon: [number, number][] }[]
  avoidNotamIds: string[] | null
  avoidKinds: ("NOTAM" | "MANUAL")[]
  via: ViaPoint[]
  viaPoints: RoutePoint[]
}

export type ViaPoint = { lat: number; lon: number }

export type RunwaySide = "dep" | "arr"

export const pointKey = (p: RoutePoint) => (p.id !== null ? `n${p.id}` : `v${p.ident}@${p.lat},${p.lon}`)

export function legKey(a: RoutePoint, b: RoutePoint) {
  const ka = pointKey(a)
  const kb = pointKey(b)
  return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`
}

const toRef = (p: RoutePoint): PointRef => (p.id !== null ? { id: p.id } : { ident: p.ident, lat: p.lat, lon: p.lon })

function coreFallback(r: RouteState): [number, number] {
  const n = r.points.length
  return [r.sidChain.length ? r.sidChain.length - 1 : 1, r.starChain.length ? n - r.starChain.length : n - 1]
}

function newRoute(
  origin: string,
  destination: string,
  level: AirwayLevel | null,
  avoidFirs: string[],
  avoidNotamIds: string[] | null,
  avoidKinds: ("NOTAM" | "MANUAL")[]
): RouteState {
  return {
    origin,
    destination,
    runwayDep: null,
    runwayArr: null,
    sid: null,
    star: null,
    level,
    avoidFirs,
    avoidNotamIds,
    avoidKinds,
    points: [],
    legs: [],
    km: 0,
    directKm: 0,
    sidChain: [],
    starChain: [],
    dct: new Set(),
    edited: false,
    altitudes: new Map(),
    avoidZones: [],
    via: [],
    viaPoints: []
  }
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err))

export function usePlanner(source: string | null) {
  const [route, setRoute] = useState<RouteState | null>(null)
  const [depRunways, setDepRunways] = useState<Runway[]>([])
  const [arrRunways, setArrRunways] = useState<Runway[]>([])
  const [sids, setSids] = useState<Procedure[]>([])
  const [stars, setStars] = useState<Procedure[]>([])
  const [error, setError] = useState("")
  const [warnings, setWarnings] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [hoveredLeg, setHoveredLeg] = useState<number | null>(null)
  const [fitToken, setFitToken] = useState(0)

  const routeRef = useRef<RouteState | null>(null)
  const seq = useRef(0)

  const commit = useCallback((next: RouteState | null) => {
    routeRef.current = next
    setRoute(next)
  }, [])

  const clear = useCallback(() => {
    seq.current += 1
    commit(null)
    setDepRunways([])
    setArrRunways([])
    setSids([])
    setStars([])
    setError("")
    setWarnings([])
    setBusy(false)
    setHoveredLeg(null)
  }, [commit])

  useEffect(() => {
    clear()
  }, [source, clear])

  const requestRoute = useCallback(
    async (fit = true): Promise<boolean> => {
      const r = routeRef.current
      if (!r) return false
      const mine = ++seq.current
      setBusy(true)
      try {
        const res = await plannerApi.route({
          source,
          origin: r.origin,
          destination: r.destination,
          runway_dep: r.runwayDep,
          runway_arr: r.runwayArr,
          sid: r.sid,
          star: r.star,
          avoid_notams: true,
          avoid_kinds: r.avoidKinds,
          avoid_firs: r.avoidFirs,
          avoid_notam_ids: r.avoidNotamIds ?? undefined,
          level: r.level,
          edited: r.edited ? { path: r.points.map(toRef), fallback: coreFallback(r) } : null,
          via: r.via
        })
        if (mine !== seq.current) return false
        setError("")
        setWarnings(res.warnings)
        commit({
          ...r,
          points: res.points,
          legs: res.legs,
          km: res.km,
          directKm: res.direct_km,
          sidChain: res.sid?.chain ?? [],
          starChain: res.star?.chain ?? [],
          avoidZones: res.avoid_zones ?? [],
          viaPoints: res.via_points ?? [],
          via: (res.via_points ?? []).map((p) => ({ lat: p.lat, lon: p.lon })),
          altitudes: new Map(
            res.points
              .filter((p) => p.id !== null && p.altitude)
              .map((p): [number, Altitude] => [p.id as number, p.altitude as Altitude])
          ),
          sid: res.sid?.key ?? null,
          star: res.star?.key ?? null
        })
        if (fit) setFitToken((value) => value + 1)
        return true
      } catch (err) {
        if (mine === seq.current) {
          setError(messageOf(err))
          if (!routeRef.current?.points.length) commit(null)
        }
        return false
      } finally {
        if (mine === seq.current) setBusy(false)
      }
    },
    [source, commit]
  )

  const calculate = useCallback(
    async (
      originRaw: string,
      destinationRaw: string,
      level: AirwayLevel | null,
      avoidFirs: string[] = [],
      avoidNotamIds: string[] | null = null,
      avoidKinds: ("NOTAM" | "MANUAL")[] = ["NOTAM", "MANUAL"]
    ) => {
      setError("")
      setWarnings([])
      const origin = originRaw.trim().toUpperCase()
      const destination = destinationRaw.trim().toUpperCase()
      if (!origin || !destination) {
        setError("Informe origem e destino.")
        return
      }
      setDepRunways([])
      setArrRunways([])
      setSids([])
      setStars([])
      commit(newRoute(origin, destination, level, avoidFirs, avoidNotamIds, avoidKinds))
      if (!(await requestRoute())) return
      try {
        const [dep, arr] = await Promise.all([
          plannerApi.airport(source, origin),
          plannerApi.airport(source, destination)
        ])
        setDepRunways(dep.runways)
        setArrRunways(arr.runways)
      } catch (err) {
        setError(messageOf(err))
      }
    },
    [source, commit, requestRoute]
  )

  const pickRunway = useCallback(
    async (side: RunwaySide, runway: string) => {
      const r = routeRef.current
      if (!r) return
      const next = {
        ...r,
        [side === "dep" ? "runwayDep" : "runwayArr"]: runway
      }
      if (!next.runwayDep || !next.runwayArr) {
        commit(next)
        return
      }
      commit({ ...next, sid: "auto", star: "auto", edited: false })
      if (!(await requestRoute())) return
      try {
        const [sidList, starList] = await Promise.all([
          plannerApi.procedures(source, next.origin, "SID"),
          plannerApi.procedures(source, next.destination, "STAR")
        ])
        setSids(sidList)
        setStars(starList)
      } catch (err) {
        setError(messageOf(err))
      }
    },
    [source, commit, requestRoute]
  )

  const setLevel = useCallback(
    async (level: AirwayLevel | null) => {
      const r = routeRef.current
      if (!r) return
      commit({ ...r, level, edited: false, dct: new Set() })
      await requestRoute()
    },
    [commit, requestRoute]
  )

  const setProcedure = useCallback(
    async (kind: "sid" | "star", key: string | null) => {
      const r = routeRef.current
      if (!r) return
      commit({ ...r, [kind]: key })
      await requestRoute()
    },
    [commit, requestRoute]
  )

  const annotate = useCallback(
    async (refs: PointRef[]): Promise<AnnotateOut | null> => {
      try {
        setError("")
        return await plannerApi.annotate(
          source,
          refs,
          routeRef.current?.level ?? null,
          routeRef.current?.avoidFirs ?? []
        )
      } catch (err) {
        setError(messageOf(err))
        return null
      }
    },
    [source]
  )

  const applyEdit = useCallback(
    (out: AnnotateOut, dct: Set<string>) => {
      const r = routeRef.current
      if (!r) return
      commit({
        ...r,
        points: out.points.map((p) => ({
          ...p,
          altitude: p.id !== null ? (r.altitudes.get(p.id) ?? null) : null
        })),
        legs: out.legs,
        km: out.km,
        edited: true,
        dct,
        via: [],
        viaPoints: []
      })
      setFitToken((value) => value + 1)
    },
    [commit]
  )

  const dctWithout = (r: RouteState, k: number) => {
    const dct = new Set(r.dct)
    const old = r.points[k + 1]
    dct.delete(legKey(r.points[k], old))
    if (r.points[k + 2]) dct.delete(legKey(old, r.points[k + 2]))
    return dct
  }

  const replaceFix = useCallback(
    async (k: number, ident: string): Promise<boolean> => {
      const r = routeRef.current
      if (!r) return false
      const refs = r.points.map(toRef)
      refs[k + 1] = { ident: ident.trim() }
      const out = await annotate(refs)
      if (!out) return false
      applyEdit(out, dctWithout(r, k))
      return true
    },
    [annotate, applyEdit]
  )

  const insertAfter = useCallback(
    async (k: number) => {
      const r = routeRef.current
      if (!r) return
      const refs = r.points.map(toRef)
      refs.splice(k + 1, 0, refs[k + 1])
      const out = await annotate(refs)
      if (out) applyEdit(out, r.dct)
    },
    [annotate, applyEdit]
  )

  const remove = useCallback(
    async (k: number) => {
      const r = routeRef.current
      if (!r || r.points.length <= 2 || k + 1 >= r.points.length - 1) return
      const refs = r.points.map(toRef)
      refs.splice(k + 1, 1)
      const out = await annotate(refs)
      if (out) applyEdit(out, dctWithout(r, k))
    },
    [annotate, applyEdit]
  )

  const toggleDct = useCallback(
    (k: number) => {
      const r = routeRef.current
      if (!r) return
      const key = legKey(r.points[k], r.points[k + 1])
      const dct = new Set(r.dct)
      if (!dct.delete(key)) dct.add(key)
      commit({ ...r, dct })
    },
    [commit]
  )

  const changeVia = useCallback(
    async (via: ViaPoint[]) => {
      const r = routeRef.current
      if (!r) return
      commit({ ...r, via, edited: false, dct: new Set() })
      const ok = await requestRoute(false)
      if (!ok) {
        if (routeRef.current?.via === via) commit({ ...routeRef.current, via: r.via })
        return
      }
      const depois = routeRef.current
      if (depois && via.length > r.via.length && depois.points.map(pointKey).join() === r.points.map(pointKey).join()) {
        const novo = depois.viaPoints.find((p) => !r.viaPoints.some((v) => pointKey(v) === pointKey(p)))
        setWarnings((atual) => [
          ...atual,
          novo
            ? `O fixo mais próximo de onde você soltou (${novo.ident}) já estava na rota. Arraste um pouco mais longe.`
            : "A rota não mudou: solte o ponto mais longe da linha."
        ])
      }
    },
    [commit, requestRoute]
  )

  const addVia = useCallback(
    (leg: number, p: ViaPoint) => {
      const r = routeRef.current
      if (!r) return
      const keys = r.points.map(pointKey)
      const before = r.viaPoints.filter((v) => {
        const i = keys.indexOf(pointKey(v))
        return i >= 0 && i <= leg
      }).length
      const via = [...r.via]
      via.splice(before, 0, p)
      void changeVia(via)
    },
    [changeVia]
  )

  const moveVia = useCallback(
    (i: number, p: ViaPoint) => {
      const r = routeRef.current
      if (!r) return
      void changeVia(r.via.map((v, k) => (k === i ? p : v)))
    },
    [changeVia]
  )

  const removeVia = useCallback(
    (i: number) => {
      const r = routeRef.current
      if (!r) return
      void changeVia(r.via.filter((_, k) => k !== i))
    },
    [changeVia]
  )

  const clearVia = useCallback(() => void changeVia([]), [changeVia])

  return {
    route,
    depRunways,
    arrRunways,
    sids,
    stars,
    error,
    warnings,
    busy,
    hoveredLeg,
    fitToken,
    calculate,
    pickRunway,
    setLevel,
    setProcedure,
    replaceFix,
    insertAfter,
    remove,
    toggleDct,
    addVia,
    moveVia,
    removeVia,
    clearVia,
    setHoveredLeg,
    clear
  }
}

export type Planner = ReturnType<typeof usePlanner>
