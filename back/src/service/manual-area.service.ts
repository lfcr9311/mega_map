import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { PrismaService } from '../prisma/prisma.service'

export type LatLon = [number, number]

export type ManualAreaOut = {
  id: string
  nome: string
  coords_latlon: LatLon[]
  origem: string
  ativa: boolean
  criada_em: string
}

export function validarAnel(coords: unknown): LatLon[] {
  if (!Array.isArray(coords))
    throw new BadRequestException('coords deve ser uma lista de [lat, lon]')

  const anel = coords.map((ponto) => {
    const [lat, lon] = Array.isArray(ponto) ? ponto.map(Number) : [NaN, NaN]
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180
    ) {
      throw new BadRequestException(
        `coordenada inválida: ${JSON.stringify(ponto)}`,
      )
    }
    return [lat, lon] as LatLon
  })

  if (anel.length < 3)
    throw new BadRequestException('a área precisa de pelo menos 3 pontos')

  const [primeiro, ultimo] = [anel[0], anel[anel.length - 1]]
  if (primeiro[0] !== ultimo[0] || primeiro[1] !== ultimo[1])
    anel.push(primeiro)
  return anel
}

@Injectable()
export class ManualAreaService {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<ManualAreaOut[]> {
    const rows = await this.prisma.manualArea.findMany({
      orderBy: { createdAt: 'asc' },
    })
    return rows.map((row) => this.toOut(row))
  }

  async zonas(): Promise<{ id: string; polygon: LatLon[] }[]> {
    return (await this.list())
      .filter((a) => a.ativa)
      .map((a) => ({
        id: `Área manual ${a.nome}`,
        polygon: a.coords_latlon,
      }))
  }

  async create(
    areas: { nome: string; coords: unknown; origem?: string }[],
  ): Promise<ManualAreaOut[]> {
    const usados = new Set(
      (await this.prisma.manualArea.findMany({ select: { nome: true } })).map(
        (a) => a.nome,
      ),
    )

    const dados = areas.map((area) => {
      const coords = validarAnel(area.coords)
      return {
        nome: this.nomeUnico(area.nome.trim() || 'AREA', usados),
        coords,
        origem: area.origem ?? 'MANUAL',
      }
    })

    const criadas = await this.prisma.$transaction(
      dados.map((data) => this.prisma.manualArea.create({ data })),
    )
    return criadas.map((row) => this.toOut(row))
  }

  async setAtiva(id: string, ativa: boolean): Promise<ManualAreaOut> {
    try {
      return this.toOut(
        await this.prisma.manualArea.update({ where: { id }, data: { ativa } }),
      )
    } catch {
      throw new NotFoundException('Área não encontrada')
    }
  }

  async remove(id: string): Promise<void> {
    try {
      await this.prisma.manualArea.delete({ where: { id } })
    } catch {
      throw new NotFoundException('Área não encontrada')
    }
  }

  async removeAll(): Promise<{ removidas: number }> {
    const { count } = await this.prisma.manualArea.deleteMany()
    return { removidas: count }
  }

  private nomeUnico(nome: string, usados: Set<string>): string {
    let candidato = nome
    for (let sufixo = 2; usados.has(candidato); sufixo++)
      candidato = `${nome} #${sufixo}`
    usados.add(candidato)
    return candidato
  }

  private toOut(row: {
    id: string
    nome: string
    coords: unknown
    origem: string
    ativa: boolean
    createdAt: Date
  }): ManualAreaOut {
    return {
      id: row.id,
      nome: row.nome,
      coords_latlon: row.coords as LatLon[],
      origem: row.origem,
      ativa: row.ativa,
      criada_em: row.createdAt.toISOString(),
    }
  }
}
