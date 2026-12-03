import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import type { GraphMeta, NavgraphFile } from '../graph/nav-graph'
import type { NavBuildOptions, NavSource } from '../sources/nav-source'
import { applyDirections, buildNavgraph, FORMAT_VERSION } from './navgraph-builder'

export const NAVGRAPH_FILE = 'navgraph.json.gz'

export const navgraphPath = (dataDir: string, sourceId: string) => join(dataDir, 'build', sourceId, NAVGRAPH_FILE)

export async function buildSource(source: NavSource, options: NavBuildOptions & { area?: string[] }): Promise<string> {
  const started = Date.now()
  options.log(`[${source.id}] extraindo parametros`)
  const result = await source.build(options)

  options.log(`[${source.id}] compilando grafo de rotas`)
  const graph = buildNavgraph(result.data, options.area)

  let directions: GraphMeta['directions'] = result.directions ?? null
  if (result.segments) {
    const rep = applyDirections(graph, result.segments)
    directions = {
      source: result.directionsLabel ?? 'externa',
      segments: rep.segments,
      one_way: rep.one_way,
      marked_edges: rep.marked,
      missing: rep.missing.length,
    }
    options.log(`${rep.segments} trechos | ${rep.one_way} de sentido unico | ${rep.marked} pernas marcadas | ${rep.missing.length} sem perna`)
    for (const msg of [...(result.problems ?? []), ...rep.missing.map((m) => `sem perna no banco: ${m}`)]) {
      options.log(`! ${msg}`)
    }
  }

  const doc: NavgraphFile = {
    format: FORMAT_VERSION,
    meta: {
      source: source.id,
      cycle: result.cycle,
      area: options.area?.length ? options.area : null,
      built_at: new Date().toISOString().slice(0, 19) + '+00:00',
      directions,
    },
    graph,
  }
  const path = navgraphPath(options.dataDir, source.id)
  mkdirSync(join(options.dataDir, 'build', source.id), { recursive: true })
  writeFileSync(path, gzipSync(JSON.stringify(doc), { level: 6 }))

  const procs = Object.values(graph.p).reduce((sum, list) => sum + list.length, 0)
  options.log(`${graph.n.length} nos | ${graph.e.length} arestas | ${procs} procedimentos`)
  options.log(`${path} (${(statSync(path).size / 1e6).toFixed(1)} MB) em ${((Date.now() - started) / 1000).toFixed(1)}s`)
  return path
}
