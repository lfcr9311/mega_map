import { BadRequestException, Injectable, Logger } from '@nestjs/common'
import { haversineKm, LatLon, pointInPolygon } from '../nav/geo'
import { FirInfo, FirInfoService } from './fir-info.service'
import { FirService } from './fir.service'
import { WorldFirService } from './world-fir.service'

const KM_POR_NM = 1.852
const PASSO_NM = 1
const MINIMO_NM = 1
const EMENDA_NM = 5

type Candidata = {
  ident: string
  nome: string
  pais: string
  fonte: 'DECEA' | 'VATSpy'
  poligonos: LatLon[][][]
  caixa: [number, number, number, number]
  areaCaixa: number
}

export type FirNaRota = {
  ordem: number
  ident: string
  nome: string
  pais: string
  fonte: 'DECEA' | 'VATSpy'
  entrada_nm: number
  saida_nm: number
  distancia_nm: number
  entrada: LatLon
  saida: LatLon
  horario_entrada?: string
  horario_saida?: string
  dias_entrada?: number
  info: FirInfo | null
}

export type FirsDaRota = {
  distancia_total_nm: number
  sem_fir_nm: number
  firs: FirNaRota[]
}

type Trecho = {
  ident: string
  inicioNm: number
  fimNm: number
  inicio: LatLon
  fim: LatLon
}

@Injectable()
export class FirRouteService {
  private readonly logger = new Logger(FirRouteService.name)

  constructor(
    private readonly decea: FirService,
    private readonly world: WorldFirService,
    private readonly infos: FirInfoService,
  ) {}

  async firsDaRota(
    coords: unknown[],
    horarioDecolagem?: string,
    velocidadeKt?: number,
  ): Promise<FirsDaRota> {
    const rota = this.validarCoords(coords)
    const [candidatas, infos] = await Promise.all([
      this.candidatas(),
      this.infos.byIdent(),
    ])
    const porIdent = new Map(candidatas.map((c) => [c.ident, c]))

    const { trechos, total } = this.percorrer(rota, candidatas)
    const firs = trechos.map((t, i): FirNaRota => {
      const c = porIdent.get(t.ident)!
      const info = infos.get(t.ident) ?? null
      return {
        ordem: i + 1,
        ident: t.ident,
        nome: info?.nome ?? c.nome,
        pais: info?.pais ?? c.pais,
        fonte: c.fonte,
        entrada_nm: arred(t.inicioNm),
        saida_nm: arred(t.fimNm),
        distancia_nm: arred(t.fimNm - t.inicioNm),
        entrada: t.inicio,
        saida: t.fim,
        ...this.horarios(t, horarioDecolagem, velocidadeKt),
        info,
      }
    })

    const dentro = firs.reduce((soma, f) => soma + f.distancia_nm, 0)
    return {
      distancia_total_nm: arred(total),
      sem_fir_nm: arred(Math.max(0, total - dentro)),
      firs,
    }
  }

  private percorrer(
    rota: LatLon[],
    candidatas: Candidata[],
  ): { trechos: Trecho[]; total: number } {
    const trechos: Trecho[] = []
    let atual: Trecho | null = null
    let total = 0

    const visitar = (p: LatLon, nm: number) => {
      const ident = this.firNoPonto(p, candidatas)

      if (atual && atual.ident === ident) {
        atual.fimNm = nm
        atual.fim = p
        return
      }

      if (atual) trechos.push(atual)
      atual = ident
        ? { ident, inicioNm: nm, fimNm: nm, inicio: p, fim: p }
        : null
    }

    visitar(rota[0], 0)

    for (let i = 1; i < rota.length; i++) {
      const a = rota[i - 1]
      const b = rota[i]
      const nm = haversineKm(a[0], a[1], b[0], b[1]) / KM_POR_NM
      const passos = Math.max(1, Math.ceil(nm / PASSO_NM))

      for (let k = 1; k <= passos; k++) {
        const f = k / passos
        visitar(
          [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f],
          total + nm * f,
        )
      }

      total += nm
    }

    if (atual) trechos.push(atual)
    return { trechos: this.limpar(trechos), total }
  }

  private limpar(trechos: Trecho[]): Trecho[] {
    const resultado: Trecho[] = []

    for (const t of trechos.filter((t) => t.fimNm - t.inicioNm >= MINIMO_NM)) {
      const anterior = resultado[resultado.length - 1]

      if (
        anterior &&
        anterior.ident === t.ident &&
        t.inicioNm - anterior.fimNm <= EMENDA_NM
      ) {
        anterior.fimNm = t.fimNm
        anterior.fim = t.fim
      } else {
        resultado.push({ ...t })
      }
    }

    return resultado
  }

  private firNoPonto(p: LatLon, candidatas: Candidata[]): string | null {
    let melhor: Candidata | null = null

    for (const c of candidatas) {
      const [minLat, minLon, maxLat, maxLon] = c.caixa
      if (p[0] < minLat || p[0] > maxLat || p[1] < minLon || p[1] > maxLon)
        continue
      if (!c.poligonos.some((poli) => this.dentro(p, poli))) continue

      if (
        !melhor ||
        (c.fonte === 'DECEA' && melhor.fonte !== 'DECEA') ||
        (c.fonte === melhor.fonte && c.areaCaixa < melhor.areaCaixa)
      ) {
        melhor = c
      }
    }

    return melhor?.ident ?? null
  }

  private dentro(p: LatLon, [contorno, ...buracos]: LatLon[][]): boolean {
    return (
      pointInPolygon(p, contorno) && !buracos.some((b) => pointInPolygon(p, b))
    )
  }

  private async candidatas(): Promise<Candidata[]> {
    const [brasil, mundo] = await Promise.all([
      this.decea.findAll().catch((error: unknown) => {
        this.logger.warn(`FIRs do Brasil indisponíveis: ${String(error)}`)
        return []
      }),
      this.world.findAll().catch((error: unknown) => {
        this.logger.warn(`FIRs do mundo indisponíveis: ${String(error)}`)
        return []
      }),
    ])

    const candidatas: Candidata[] = []
    const adicionar = (c: Omit<Candidata, 'caixa' | 'areaCaixa'>) => {
      const pontos = c.poligonos.flatMap(([contorno]) => contorno)
      if (pontos.length < 3) return
      const lats = pontos.map(([lat]) => lat)
      const lons = pontos.map(([, lon]) => lon)
      const caixa: Candidata['caixa'] = [
        Math.min(...lats),
        Math.min(...lons),
        Math.max(...lats),
        Math.max(...lons),
      ]
      candidatas.push({
        ...c,
        caixa,
        areaCaixa: (caixa[2] - caixa[0]) * (caixa[3] - caixa[1]),
      })
    }

    for (const fir of brasil) {
      adicionar({
        ident: fir.ident || fir.icaocode,
        nome: fir.nome,
        pais: 'Brasil',
        fonte: fir.fonte,
        poligonos: [[fir.coords_latlon]],
      })
    }

    for (const fir of mundo) {
      adicionar({
        ident: fir.id,
        nome: fir.nome,
        pais: fir.pais,
        fonte: 'VATSpy',
        poligonos: fir.poligonos,
      })
    }

    return candidatas
  }

  private horarios(
    t: Trecho,
    horarioDecolagem?: string,
    velocidadeKt?: number,
  ): Pick<FirNaRota, 'horario_entrada' | 'horario_saida' | 'dias_entrada'> {
    if (!horarioDecolagem || !velocidadeKt) return {}

    const decolagem =
      Number(horarioDecolagem.slice(0, 2)) * 60 +
      Number(horarioDecolagem.slice(2))
    const minutos = (nm: number) =>
      decolagem + Math.round((nm / velocidadeKt) * 60)
    const entrada = minutos(t.inicioNm)

    return {
      horario_entrada: hhmm(entrada),
      horario_saida: hhmm(minutos(t.fimNm)),
      dias_entrada: Math.floor(entrada / 1440),
    }
  }

  private validarCoords(coords: unknown[]): LatLon[] {
    const rota = coords.map(
      (p) =>
        (Array.isArray(p)
          ? [Number(p[0]), Number(p[1])]
          : [NaN, NaN]) as LatLon,
    )

    if (
      rota.some(
        ([lat, lon]) =>
          !Number.isFinite(lat) ||
          !Number.isFinite(lon) ||
          Math.abs(lat) > 90 ||
          Math.abs(lon) > 180,
      )
    ) {
      throw new BadRequestException(
        'Coordenadas inválidas: use [[lat, lon], ...].',
      )
    }

    return rota
  }
}

const arred = (nm: number) => Math.round(nm * 10) / 10

function hhmm(minutos: number): string {
  const m = ((minutos % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}${String(m % 60).padStart(2, '0')}`
}
