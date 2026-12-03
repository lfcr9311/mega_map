import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common'
import { NotamsService } from '../../service/notam.service'
import { circleToPolygon, LatLon } from '../geo'
import type { ZoneIn } from './contract'

const TTL_MS = Number(process.env.NAV_NOTAM_TTL_S ?? 300) * 1000
const WAIT_MS = Number(process.env.NAV_NOTAM_WAIT_MS ?? 5000)

export interface NotamZone extends ZoneIn {
  number: string
  fir: string
  text: string
}

@Injectable()
export class NotamZonesService implements OnApplicationBootstrap {
  private readonly logger = new Logger(NotamZonesService.name)
  private zones: NotamZone[] = []
  private warning: string | null = null
  private fetchedAt: number | null = null
  private inFlight: Promise<void> | null = null

  constructor(private readonly notams: NotamsService) {}

  onApplicationBootstrap() {
    void this.startRefresh()
  }

  async current(): Promise<{ zones: NotamZone[]; warning: string | null }> {
    if (this.fetchedAt === null || Date.now() - this.fetchedAt > TTL_MS) {
      if (this.fetchedAt === null) {
        let timer: NodeJS.Timeout | undefined
        const timedOut = await Promise.race([
          this.startRefresh().then(() => false),
          new Promise<boolean>((resolve) => {
            timer = setTimeout(() => resolve(true), WAIT_MS)
          }),
        ])
        clearTimeout(timer)
        if (timedOut) {
          return { zones: this.zones, warning: 'NOTAMs ainda carregando: a rota foi calculada sem desvio de NOTAM.' }
        }
      } else {
        void this.startRefresh()
      }
    }
    return { zones: this.zones, warning: this.warning }
  }

  private startRefresh(): Promise<void> {
    this.inFlight ??= this.refresh()
      .catch((error) => {
        this.warning = 'NOTAMs indisponíveis: a rota foi calculada sem desvio de NOTAM atualizado.'
        this.fetchedAt = Date.now()
        this.logger.error('Falha ao carregar áreas de NOTAM', error as Error)
      })
      .finally(() => {
        this.inFlight = null
      })
    return this.inFlight
  }

  private async refresh() {
    const failuresBefore = this.notams.aiswebFailures
    const grouped = await this.notams.getAreasNotamAgrupadas(true)
    const zones: NotamZone[] = []
    for (const [fir, areas] of Object.entries(grouped)) {
      for (const area of areas) {
        const polygon: LatLon[] =
          area.geometry_type === 'CIRCLE' && area.center && area.radius_m
            ? circleToPolygon(area.center, area.radius_m)
            : area.coords_latlon
        if (polygon.length < 3) continue
        zones.push({ id: area.numero_notam, number: area.numero_notam, fir, text: area.texto_notam, polygon })
      }
    }
    const failed = this.notams.aiswebFailures - failuresBefore
    this.warning = failed ? `NOTAMs incompletos: ${failed} consulta(s) ao AISWEB falharam; o desvio pode não cobrir todas as áreas.` : null
    this.zones = zones
    this.fetchedAt = Date.now()
    this.logger.log(`${zones.length} areas de NOTAM carregadas para o desvio`)
  }
}
