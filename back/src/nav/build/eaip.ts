import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const EAIP_URL = 'https://aisweb.decea.mil.br/eaip'

const DAY_MS = 86_400_000
const AIRAC_REF = Date.UTC(2020, 0, 2)

const TOKENS =
  /<tr id="(?<pt>[A-Z0-9]{2,5})" style="text-align: left" valign="middle"|<td(?<td>[^>]*)>\s*<span[^>]*>\s*<span[^>]*font-size:40px;">\s*(?<sym>[^<\s]*)\s*</g
const ROUTE_PAGE = /ENR 3\.2 ([A-Z0-9]+)-pt-BR\.html/g
const AMDTS = /var amdts\s*=\s*(\[.*?\])\s*(?:;|\n)/s

export interface Segment {
  route: string
  start: string
  end: string
  forward: boolean
  backward: boolean
}

export const isOneWay = (s: Segment) => s.forward !== s.backward

const yearOf = (t: number) => new Date(t).getUTCFullYear()

export function airacDate(cycle: string): number {
  const year = 2000 + Number(cycle.slice(0, 2))
  const num = Number(cycle.slice(2))
  const step = 28 * DAY_MS
  let d = AIRAC_REF
  while (yearOf(d) < year) d += step
  while (yearOf(d) > year) d -= step
  while (yearOf(d - step) === year) d -= step
  d += step * (num - 1)
  if (yearOf(d) !== year) throw new Error(`ciclo AIRAC invalido: ${cycle}`)
  return d
}

export function pickAmendment(indexHtml: string, effective: number): string {
  const m = AMDTS.exec(indexHtml)
  if (!m) throw new Error('lista de emendas nao encontrada na pagina da eAIP')
  type Ymd = { year: string; month: string; day: string }
  const date = (d: Ymd) => Date.UTC(Number(d.year), Number(d.month) - 1, Number(d.day))
  let best: { eff: number; pub: number; dir: string } | null = null
  for (const a of JSON.parse(m[1]) as { effective: Ymd; publication: Ymd; dir: string }[]) {
    const eff = date(a.effective)
    const pub = date(a.publication)
    if (eff <= effective && (!best || eff > best.eff || (eff === best.eff && pub > best.pub))) {
      best = { eff, pub, dir: a.dir }
    }
  }
  if (!best) throw new Error(`nenhuma emenda da eAIP em vigor em ${new Date(effective).toISOString().slice(0, 10)}`)
  return best.dir
}

export function routePages(menuHtml: string): string[] {
  return [...new Set([...menuHtml.matchAll(ROUTE_PAGE)].map((m) => m[1]))].sort()
}

export function parseRoutePage(html: string, route: string): { segments: Segment[]; problems: string[] } {
  const problems: string[] = []
  if (html.includes('class="deleted"')) {
    problems.push(`${route}: pagina tem trechos marcados como removidos; conferir a leitura`)
  }
  const segments: Segment[] = []
  let last: string | null = null
  let cols: string[] = []
  for (const m of html.matchAll(TOKENS)) {
    const pt = m.groups?.pt
    if (pt) {
      if (last !== null) {
        if (cols.length === 2) {
          segments.push({ route, start: last, end: pt, forward: cols.includes('↓'), backward: cols.includes('↑') })
        } else if (cols.length) {
          problems.push(`${route}: ${last}-${pt} com ${cols.length} colunas de sentido`)
        }
      }
      last = pt
      cols = []
    } else {
      const sym = m.groups?.sym ?? ''
      if (!['↓', '↑', 'x'].includes(sym)) {
        problems.push(`${route}: simbolo de sentido desconhecido '${sym}' depois de ${last}`)
      }
      const span = (m.groups?.td ?? '').includes('colspan="2"') ? 2 : 1
      for (let k = 0; k < span; k++) cols.push(sym)
    }
  }
  return { segments, problems }
}

function save(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text, 'utf-8')
}

async function download(url: string): Promise<string> {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) })
  if (!response.ok) throw new Error(`Erro HTTP ${response.status} em ${url}`)
  return response.text()
}

export async function fetchSegments(cycle: string, cacheDir: string, log: (message: string) => void) {
  const get = async (url: string, path: string) => {
    if (existsSync(path)) return readFileSync(path, 'utf-8')
    const text = await download(url)
    save(path, text)
    await new Promise((resolve) => setTimeout(resolve, 200))
    return text
  }

  const effective = airacDate(cycle)
  const indexPath = join(cacheDir, 'index.html')
  let index: string
  try {
    index = await download(EAIP_URL)
    save(indexPath, index)
  } catch (error) {
    if (!existsSync(indexPath)) throw error
    log(`eAIP fora do ar; usando o indice em cache (${indexPath})`)
    index = readFileSync(indexPath, 'utf-8')
  }
  const amendment = pickAmendment(index, effective)
  const base = `${EAIP_URL}/${encodeURI(amendment)}/eAIP`
  const folder = join(cacheDir, amendment)
  log(`eAIP ${amendment} (ciclo ${cycle})`)

  const routes = routePages(await get(`${base}/menu.html`, join(folder, 'menu.html')))
  const segments: Segment[] = []
  const problems: string[] = []
  for (const route of routes) {
    const html = await get(`${base}/${encodeURI(`ENR 3.2 ${route}-pt-BR.html`)}`, join(folder, `ENR 3.2 ${route}.html`))
    const page = parseRoutePage(html, route)
    if (!page.segments.length) page.problems.push(`${route}: nenhum trecho lido`)
    segments.push(...page.segments)
    problems.push(...page.problems)
  }
  return { amendment, segments, problems }
}
