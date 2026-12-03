import { Injectable, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common'
import { FirService } from '../../service/fir.service'
import { WorldFirService } from '../../service/world-fir.service'
import type { ZoneIn } from './contract'

@Injectable()
export class AvoidFirsService {
  constructor(
    private readonly world: WorldFirService,
    private readonly decea: FirService,
  ) {}

  async zones(requested?: string[]): Promise<ZoneIn[]> {
    const ids = [...new Set((requested ?? []).map((id) => id.trim().toUpperCase()).filter(Boolean))]
    if (!ids.length) return []

    const found = new Map<string, ZoneIn[]>()
    for (const fir of await this.load(() => this.world.findAll(), 'do mundo')) {
      if (ids.includes(fir.id)) {
        found.set(fir.id, fir.poligonos.map(([outer]) => ({ id: fir.id, polygon: outer })))
      }
    }

    if (found.size < ids.length) {
      for (const fir of await this.load(() => this.decea.findAll(), 'do DECEA')) {
        if (ids.includes(fir.ident)) {
          found.set(fir.ident, [{ id: fir.ident, polygon: fir.coords_latlon }])
        }
      }
    }

    const missing = ids.filter((id) => !found.has(id))
    if (missing.length) {
      throw new UnprocessableEntityException(`FIR não encontrada: ${missing.join(', ')}.`)
    }

    return ids.flatMap((id) => found.get(id)!)
  }

  private async load<T>(fetchFirs: () => Promise<T[]>, label: string): Promise<T[]> {
    try {
      return await fetchFirs()
    } catch {
      throw new ServiceUnavailableException(`Não foi possível obter as FIRs ${label}: a rota não foi calculada.`)
    }
  }
}
