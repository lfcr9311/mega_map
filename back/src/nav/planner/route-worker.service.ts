import { Injectable, OnModuleDestroy } from '@nestjs/common'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { NavDataService } from '../data/nav-data.service'
import type { RouteIn, RouteOut, ZoneIn } from './contract'
import { NavRequestError } from './route-engine'

type Pending = { resolve: (value: RouteOut) => void; reject: (reason: Error) => void }

@Injectable()
export class RouteWorkerService implements OnModuleDestroy {
  private readonly workers = new Map<string, Worker>()
  private readonly pending = new Map<number, Pending>()
  private seq = 0

  constructor(private readonly navData: NavDataService) {}

  plan(sourceId: string, body: RouteIn, zones: ZoneIn[], firs: ZoneIn[]): Promise<RouteOut> {
    const worker = this.workerFor(sourceId)
    const id = ++this.seq
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      worker.postMessage({ id, body, zones, firs })
    })
  }

  async onModuleDestroy() {
    await Promise.all([...this.workers.values()].map((w) => w.terminate()))
  }

  private workerFor(sourceId: string): Worker {
    const existing = this.workers.get(sourceId)
    if (existing) return existing
    const worker = new Worker(join(__dirname, 'route.worker.js'), {
      workerData: { graphPath: this.navData.graphPath(sourceId) },
    })
    worker.on('message', (msg: { id: number; result?: RouteOut; error?: { status: number; message: string } }) => {
      const job = this.pending.get(msg.id)
      if (!job) return
      this.pending.delete(msg.id)
      if (msg.error) job.reject(new NavRequestError(msg.error.status, msg.error.message))
      else job.resolve(msg.result!)
    })
    worker.on('error', (error) => {
      this.workers.delete(sourceId)
      for (const [id, job] of this.pending) {
        job.reject(error)
        this.pending.delete(id)
      }
    })
    this.workers.set(sourceId, worker)
    return worker
  }
}
