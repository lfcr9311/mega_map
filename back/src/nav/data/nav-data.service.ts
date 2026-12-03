import { Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { navgraphPath } from '../build/pipeline'
import { NavGraph } from '../graph/nav-graph'
import { NAV_SOURCES } from '../sources/registry'

export interface NavSourceInfo {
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

@Injectable()
export class NavDataService implements OnModuleInit {
  private readonly logger = new Logger(NavDataService.name)
  private readonly graphs = new Map<string, NavGraph>()
  private readonly dataDir = resolve(process.env.NAV_DATA_DIR ?? 'data')

  onModuleInit() {
    for (const source of NAV_SOURCES) {
      const path = this.graphPath(source.id)
      if (!existsSync(path)) {
        this.logger.warn(`Fonte ${source.id} sem grafo compilado (npm run nav:build -- ${source.id})`)
        continue
      }
      const graph = NavGraph.load(path)
      this.graphs.set(source.id, graph)
      this.logger.log(`Fonte ${source.id}: ciclo ${graph.meta.cycle}, ${graph.size} nos`)
    }
  }

  graphPath(sourceId: string): string {
    return navgraphPath(this.dataDir, sourceId)
  }

  get defaultSourceId(): string | null {
    const wanted = process.env.NAV_DEFAULT_SOURCE
    if (wanted && this.graphs.has(wanted)) return wanted
    return NAV_SOURCES.find((s) => this.graphs.has(s.id))?.id ?? null
  }

  resolve(source?: string | null): { id: string; graph: NavGraph } {
    const id = source?.trim().toLowerCase() || this.defaultSourceId
    const graph = id ? this.graphs.get(id) : undefined
    if (!id || !graph) {
      throw new NotFoundException(`Fonte de navegação indisponível: ${id ?? '(nenhuma compilada)'}`)
    }
    return { id, graph }
  }

  list(): NavSourceInfo[] {
    return NAV_SOURCES.map((source) => {
      const g = this.graphs.get(source.id)
      return {
        id: source.id,
        label: source.label,
        description: source.description,
        available: !!g,
        default: source.id === this.defaultSourceId,
        cycle: g?.meta.cycle ?? null,
        built_at: g?.meta.built_at ?? null,
        nodes: g?.size ?? 0,
        edges: g?.edgeCount ?? 0,
        airports: g?.byIcao.size ?? 0,
        procedures: g ? [...g.procedures.values()].reduce((sum, list) => sum + list.length, 0) : 0,
      }
    })
  }
}
