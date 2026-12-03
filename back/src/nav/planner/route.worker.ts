import { parentPort, workerData } from 'node:worker_threads'
import { NavGraph } from '../graph/nav-graph'
import type { RouteIn, ZoneIn } from './contract'
import { NavRequestError, RouteEngine } from './route-engine'

const engine = new RouteEngine(NavGraph.load(workerData.graphPath as string))

parentPort!.on('message', (msg: { id: number; body: RouteIn; zones: ZoneIn[]; firs: ZoneIn[] }) => {
  try {
    parentPort!.postMessage({ id: msg.id, result: engine.route(msg.body, msg.zones, msg.firs) })
  } catch (e) {
    const status = e instanceof NavRequestError ? e.status : 500
    parentPort!.postMessage({ id: msg.id, error: { status, message: e instanceof Error ? e.message : String(e) } })
  }
})
