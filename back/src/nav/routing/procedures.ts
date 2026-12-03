import { NavGraph, RawProcedure } from '../graph/nav-graph'

export const SID = 'S'
export const STAR = 'T'

const runwayDigits = (s?: string | null) => (s ?? '').replace(/[^0-9]/g, '')

function runwayMatches(transition: string, runway?: string | null): boolean {
  if (!runway) return false
  const a = runwayDigits(transition)
  return !!a && a === runwayDigits(runway)
}

export class ProcedureOption {
  constructor(
    readonly kind: string,
    readonly name: string,
    readonly entry: RawProcedure,
    readonly runwayTransitions: RawProcedure[],
  ) {}

  get key() {
    return `${this.name}.${this.entry.transition}`
  }

  get label() {
    return `${this.name} · ${this.entry.transition}`
  }

  servesRunway(runway: string): boolean {
    const token = `RW${runway}`
    if (this.runwayTransitions.length) {
      return this.runwayTransitions.some((t) => t.transition.toUpperCase().includes(token))
    }
    return this.label.includes(token)
  }

  runwayTransition(runway?: string | null): RawProcedure | null {
    if (!this.runwayTransitions.length) return null
    return this.runwayTransitions.find((t) => runwayMatches(t.transition, runway)) ?? this.runwayTransitions[0]
  }

  chain(runway?: string | null): number[] {
    const ent = this.entry.nodes
    const rwy = this.runwayTransition(runway)
    if (!rwy) return ent
    if (this.kind === SID) return [...rwy.nodes.slice(0, -1), ...ent]
    return [...ent, ...rwy.nodes.slice(1)]
  }

  altitudeConstraints(runway?: string | null): Map<number, [number, string]> {
    const parts = [this.entry]
    const rwy = this.runwayTransition(runway)
    if (rwy) parts.push(rwy)
    const out = new Map<number, [number, string]>()
    for (const part of parts) {
      for (const p of part.points) {
        if (p.altitudeFt) out.set(p.node, [p.altitudeFt, p.altDesc || ''])
      }
    }
    return out
  }
}

export function procedureOptions(graph: NavGraph, icao: string, kind: string): ProcedureOption[] {
  const byName = new Map<string, { ent: RawProcedure[]; rwy: RawProcedure[] }>()
  for (const p of graph.procedures.get(icao) ?? []) {
    if (p.kind !== kind) continue
    let entry = byName.get(p.name)
    if (!entry) {
      entry = { ent: [], rwy: [] }
      byName.set(p.name, entry)
    }
    ;(p.isRunwayTransition ? entry.rwy : entry.ent).push(p)
  }

  const opts: ProcedureOption[] = []
  for (const [name, { ent, rwy }] of byName) {
    if (ent.length) {
      for (const e of ent) opts.push(new ProcedureOption(kind, name, e, rwy))
    } else {
      for (const r of rwy) opts.push(new ProcedureOption(kind, name, r, []))
    }
  }
  return opts
}

export function filterByRunway(opts: ProcedureOption[], runway?: string | null): ProcedureOption[] {
  return runway ? opts.filter((o) => o.servesRunway(runway)) : opts
}

export const findOption = (opts: ProcedureOption[], key: string) => opts.find((o) => o.key === key) ?? null
