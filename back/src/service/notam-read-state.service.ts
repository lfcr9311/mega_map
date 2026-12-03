import { BadRequestException, Injectable } from '@nestjs/common'
import { PrismaService } from '../prisma/prisma.service'

type SetReadStateInput = {
  sourceId?: string | null
  numeroNotam: string
  fir?: string | null
  lido: boolean
}

type NotamReadStateRow = {
  id: string
  sourceId: string
  numeroNotam: string
  fir: string | null
  lido: boolean
  createdAt: Date
  updatedAt: Date
}

@Injectable()
export class NotamReadStateService {
  constructor(private readonly prisma: PrismaService) {}

  private normalizeString(value?: string | null): string {
    return String(value ?? '').trim()
  }

  private normalizeOptionalString(value?: string | null): string | undefined {
    const normalized = String(value ?? '').trim()
    return normalized.length > 0 ? normalized : undefined
  }

  private normalizeNumeroNotam(value: string): string {
    return String(value ?? '').trim().toUpperCase()
  }

  private buildSourceId(input: {
    sourceId?: string | null
    numeroNotam: string
    fir?: string | null
  }): string {
    const explicitSourceId = this.normalizeOptionalString(input.sourceId)

    if (explicitSourceId) {
      return explicitSourceId
    }

    const numeroNotam = this.normalizeNumeroNotam(input.numeroNotam)
    const fir = this.normalizeOptionalString(input.fir)?.toUpperCase() ?? 'SEM_FIR'

    return `${numeroNotam}::${fir}`
  }

  async setReadState(input: SetReadStateInput): Promise<{ ok: boolean }> {
    const numeroNotam = this.normalizeNumeroNotam(input.numeroNotam)
    const fir = this.normalizeOptionalString(input.fir)?.toUpperCase() ?? null
    const sourceId = this.buildSourceId({
      sourceId: input.sourceId,
      numeroNotam,
      fir,
    })

    if (!numeroNotam) {
      throw new BadRequestException('numeroNotam não informado')
    }

    await this.prisma.notamReadState.upsert({
      where: { sourceId_numeroNotam: { sourceId, numeroNotam } },
      create: { sourceId, numeroNotam, fir, lido: input.lido },
      update: { fir, lido: input.lido },
    })

    return { ok: true }
  }

  async getReadStates(): Promise<NotamReadStateRow[]> {
    return this.prisma.notamReadState.findMany({ orderBy: { updatedAt: 'desc' } })
  }

  async buildReadStateMap(): Promise<Map<string, boolean>> {
    const rows = await this.getReadStates()
    const map = new Map<string, boolean>()

    for (const row of rows) {
      const sourceId = this.normalizeString(row.sourceId)
      const numeroNotam = this.normalizeNumeroNotam(row.numeroNotam)
      const fir = this.normalizeOptionalString(row.fir)?.toUpperCase() ?? ''

      if (sourceId) {
        map.set(sourceId, !!row.lido)
      }

      if (numeroNotam) {
        map.set(numeroNotam, !!row.lido)
        map.set(`${numeroNotam}::${fir}`, !!row.lido)
      }
    }

    return map
  }

  async isRead(input: {
    sourceId?: string | null
    numeroNotam: string
    fir?: string | null
  }): Promise<boolean> {
    const map = await this.buildReadStateMap()

    const numeroNotam = this.normalizeNumeroNotam(input.numeroNotam)
    const fir = this.normalizeOptionalString(input.fir)?.toUpperCase() ?? ''
    const sourceId = this.buildSourceId({
      sourceId: input.sourceId,
      numeroNotam,
      fir,
    })

    if (map.has(sourceId)) {
      return !!map.get(sourceId)
    }

    if (map.has(`${numeroNotam}::${fir}`)) {
      return !!map.get(`${numeroNotam}::${fir}`)
    }

    if (map.has(numeroNotam)) {
      return !!map.get(numeroNotam)
    }

    return false
  }
}