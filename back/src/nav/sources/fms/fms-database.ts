import AdmZip from 'adm-zip'
import { basename } from 'node:path'
import { haversineKm, roundHalfEven } from '../../geo'
import { decodeIdent, decodeLat, decodeLon, decodeName6 } from './primitives'
import {
  ALT_DESC, FIX_TABLES, KIND_OF, NAVAID_NIBBLES, OPTIONAL_FILES, PATH_TERM,
  PROCEDURE_FILES, REQUIRED_FILES, SECTION_KIND, SECTION_TABLE,
} from './tables'

const AIRWAY_MAX_LEG_KM = 300
const NAVAID_ANCHOR_KM = 800

export interface Fix {
  ident: string
  lat: number
  lon: number
  kind: string
}

export interface Airport {
  icao: string
  lat: number
  lon: number
}

export interface Runway {
  lat: number
  lon: number
  bearing: number | null
  lengthFt: number
  elevationFt: number
}

export interface Leg {
  pathTerm: string
  fix: Fix | null
  altitudeFt: number | null
  altDesc: string
}

export interface Procedure {
  airport: string
  name: string
  transition: string
  legs: Leg[]
}

export interface AirwayLeg {
  airway: string
  frm: Fix
  to: Fix
}

const fixKm = (a: Fix, b: Fix) => haversineKm(a.lat, a.lon, b.lat, b.lon)

export class FmsDatabase {
  readonly airports: Airport[]
  readonly runways: Runway[]

  private readonly raw = new Map<string, Buffer>()
  private readonly fixCache = new Map<number, Fix[]>()

  constructor(zipPath: string) {
    this.loadFiles(zipPath)
    this.airports = this.readAirports()
    this.runways = this.readRunways()
  }

  private loadFiles(zipPath: string) {
    const wanted = new Set([...REQUIRED_FILES, ...OPTIONAL_FILES])
    for (const entry of new AdmZip(zipPath).getEntries()) {
      const base = basename(entry.entryName)
      if (wanted.has(base)) this.raw.set(base, entry.getData())
    }
    const missing = REQUIRED_FILES.filter((name) => !this.raw.has(name))
    if (missing.length) throw new Error(`tabelas ausentes no banco: ${missing.sort().join(', ')}`)
  }

  private buf(name: string): Buffer {
    return this.raw.get(name) ?? Buffer.alloc(0)
  }

  private readFixTable(code: number): Fix[] {
    const [name, rs, clat, clon] = FIX_TABLES[code]
    const buf = this.buf(name)
    const kind = KIND_OF[code]
    const out: Fix[] = []
    const n = Math.floor(buf.length / rs)
    for (let i = 0; i < n; i++) {
      const rec = buf.subarray(i * rs, (i + 1) * rs)
      out.push({ ident: decodeIdent(rec.readUInt32BE(0)), lat: decodeLat(rec, clat), lon: decodeLon(rec, clon), kind })
    }
    return out
  }

  private readAirports(): Airport[] {
    const buf = this.buf('AIRPORT.S01')
    const out: Airport[] = []
    for (let i = 0; i < Math.floor(buf.length / 40); i++) {
      const rec = buf.subarray(i * 40, (i + 1) * 40)
      out.push({ icao: decodeIdent(rec.readUInt32BE(0)), lat: decodeLat(rec, 4), lon: decodeLon(rec, 8) })
    }
    return out
  }

  private readRunways(): Runway[] {
    const buf = this.buf('RUNWAY.S01')
    const out: Runway[] = []
    for (let i = 0; i < Math.floor(buf.length / 20); i++) {
      const r = buf.subarray(i * 20, (i + 1) * 20)
      const brg = r.readUInt16BE(12) / 160
      const elevRaw = r.readUInt16BE(14)
      const elev = elevRaw > 60000 ? (elevRaw - 65536) / 4 : elevRaw / 4
      out.push({
        lat: decodeLat(r, 4),
        lon: decodeLon(r, 8),
        bearing: brg <= 360 ? brg : null,
        lengthFt: r.readUInt16BE(16) * 2,
        elevationFt: roundHalfEven(elev),
      })
    }
    return out
  }

  private airwayFix(ptr: number): Fix | null {
    const code = ptr >>> 24
    const idx = Math.floor((ptr & 0xffffff) / 32) - 1
    if (!FIX_TABLES[code] || idx < 0) return null
    let table = this.fixCache.get(code)
    if (!table) {
      table = this.readFixTable(code)
      this.fixCache.set(code, table)
    }
    return table[idx] ?? null
  }

  private readSeqSlot(nibble: number, idx: number): Fix | null {
    const entry = SECTION_TABLE[nibble]
    if (!entry || idx < 0) return null
    const [name, size] = entry
    const buf = this.buf(name)
    if ((idx + 1) * size > buf.length) return null
    const rec = buf.subarray(idx * size, (idx + 1) * size)
    if (name === 'RUNWAY.S01') {
      const num = roundHalfEven(rec.readUInt16BE(12) / 160 / 10) || 36
      return { ident: `RW${String(num).padStart(2, '0')}`, lat: decodeLat(rec, 4), lon: decodeLon(rec, 8), kind: 'RUNWAY' }
    }
    const [clat, clon] = name === 'WPT_ENRT.S01' ? [8, 12] : [4, 8]
    let ident = decodeIdent(rec.readUInt32BE(0))
    if (!ident) return null
    const kind = SECTION_KIND[nibble] ?? 'FIX'
    if (kind === 'VOR_DME' && ident.length === 4 && 'CN'.includes(ident[3])) ident = ident.slice(0, -1)
    return { ident, lat: decodeLat(rec, clat), lon: decodeLon(rec, clon), kind }
  }

  private seqFix(ptr: number, section: number, anchor: [number, number]): Fix | null {
    const nibble = section & 0x0f
    const idx = Math.floor((ptr >>> 5) / 16) - 1
    const primary = this.readSeqSlot(nibble, idx)
    if (!NAVAID_NIBBLES.includes(nibble)) return primary

    const far = (fix: Fix | null) => (fix ? haversineKm(anchor[0], anchor[1], fix.lat, fix.lon) : Infinity)
    let best = primary
    let bestD = far(primary)
    if (bestD <= NAVAID_ANCHOR_KM) return best
    for (const alt of NAVAID_NIBBLES) {
      if (alt === nibble) continue
      const cand = this.readSeqSlot(alt, idx)
      const d = far(cand)
      if (d < bestD) {
        best = cand
        bestD = d
      }
    }
    return best
  }

  *airways(): Generator<AirwayLeg> {
    const buf = this.buf('AWY_SEQ.S01')
    const nSeq = Math.floor(buf.length / 8)
    const awy = this.buf('AIRWAY.S01')

    if (!awy.length) {
      let prev: Fix | null = null
      for (let i = 0; i < nSeq; i++) {
        const fix = this.airwayFix(buf.readUInt32BE(i * 8))
        if (fix && prev && fixKm(prev, fix) < AIRWAY_MAX_LEG_KM) yield { airway: '', frm: prev, to: fix }
        prev = fix
      }
      return
    }

    const recs: [string, number][] = []
    for (let i = 0; i < Math.floor(awy.length / 8); i++) {
      recs.push([decodeIdent(awy.readUInt32BE(i * 8)), (awy.readUInt32BE(i * 8 + 4) >>> 7) - 1])
    }

    for (let k = 0; k < recs.length; k++) {
      const [name, start] = recs[k]
      const end = k + 1 < recs.length ? recs[k + 1][1] : nSeq
      if (!(0 <= start && start < end && end <= nSeq)) continue
      let prev: Fix | null = null
      for (let i = start; i < end; i++) {
        const fix = this.airwayFix(buf.readUInt32BE(i * 8))
        if (fix && prev && fixKm(prev, fix) < AIRWAY_MAX_LEG_KM) yield { airway: name, frm: prev, to: fix }
        prev = fix
      }
    }
  }

  private *procedures(kind: string): Generator<Procedure> {
    const [linkF, hdrF, seqF] = PROCEDURE_FILES[kind]
    const link = this.buf(linkF)
    const hdr = this.buf(hdrF)
    const seq = this.buf(seqF)
    const nSeq = Math.floor(seq.length / 24)

    const starts: [number, number, number][] = []
    for (let i = 0; i < Math.floor(link.length / 8); i++) {
      const a = link.readUInt32BE(i * 8)
      const h = link.readUInt32BE(i * 8 + 4) - 1
      if (h * 20 + 20 > hdr.length) continue
      starts.push([a - 1, h, (hdr.readUInt32BE(h * 20 + 8) >>> 7) - 1])
    }
    const bounds = [...new Set(starts.map((s) => s[2]).filter((f) => f >= 0 && f < nSeq))].sort((x, y) => x - y)
    const next = new Map(bounds.map((v, i) => [v, i + 1 < bounds.length ? bounds[i + 1] : nSeq]))

    for (const [aptIdx, h, first] of starts) {
      if (aptIdx < 0 || aptIdx >= this.airports.length || first < 0) continue
      const rec = hdr.subarray(h * 20, h * 20 + 20)
      const apt = this.airports[aptIdx]
      const anchor: [number, number] = [apt.lat, apt.lon]
      const legs: Leg[] = []
      const stop = next.get(first) ?? nSeq
      for (let j = first; j < stop; j++) {
        if ((j + 1) * 24 > seq.length) break
        const sr = seq.subarray(j * 24, (j + 1) * 24)
        const alt = sr.readUInt16BE(1)
        legs.push({
          pathTerm: PATH_TERM[sr[0]] ?? '??',
          fix: this.seqFix(sr.readUInt32BE(4), sr[3], anchor),
          altitudeFt: alt || null,
          altDesc: alt ? ALT_DESC[(sr[3] >> 4) & 3] : '',
        })
      }
      yield { airport: apt.icao, name: decodeName6(rec), transition: decodeIdent(rec.readUInt32BE(12)), legs }
    }
  }

  sids = () => this.procedures('SID')
  stars = () => this.procedures('STAR')
  approaches = () => this.procedures('APPR')

  runwaysOf(a: Airport): Runway[] {
    return this.runways.filter((r) => Math.abs(r.lat - a.lat) < 0.15 && Math.abs(r.lon - a.lon) < 0.15)
  }

  summary(): string {
    return `${this.airports.length} aerodromos | ${this.runways.length} pistas`
  }
}
