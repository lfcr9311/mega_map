import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { PrismaService } from '../prisma/prisma.service'
import { LatLon, validarAnel } from './manual-area.service'

export type AreaOperacionalOut = {
  id: string
  nome: string
  coords_latlon: LatLon[]
  observacao: string | null
  criada_em: string
}

@Injectable()
export class AreaOperacionalService {
  private cache: AreaOperacionalOut[] | null = null

  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<AreaOperacionalOut[]> {
    if (this.cache) return this.cache
    const rows = await this.prisma.areaOperacional.findMany({
      orderBy: { nome: 'asc' },
    })
    const lista = rows.map((row) => this.toOut(row))
    this.cache = lista
    return lista
  }

  async zonas(): Promise<{ id: string; polygon: LatLon[] }[]> {
    return (await this.list()).map((a) => ({
      id: `Área operacional ${a.nome}`,
      polygon: a.coords_latlon,
    }))
  }

  async create(
    areas: { nome: string; coords: unknown; observacao?: string }[],
  ): Promise<AreaOperacionalOut[]> {
    const usados = new Set((await this.list()).map((a) => a.nome))
    const dados = areas.map((area) => {
      const nome = area.nome.trim()
      if (!nome) throw new BadRequestException('Informe o nome da área')
      if (usados.has(nome))
        throw new BadRequestException(`Já existe uma área chamada "${nome}"`)
      usados.add(nome)
      return {
        nome,
        coords: validarAnel(area.coords),
        observacao: area.observacao?.trim() || null,
      }
    })

    const criadas = await this.prisma.$transaction(
      dados.map((data) => this.prisma.areaOperacional.create({ data })),
    )
    this.cache = null
    return criadas.map((row) => this.toOut(row))
  }

  async remove(id: string): Promise<void> {
    try {
      await this.prisma.areaOperacional.delete({ where: { id } })
    } catch {
      throw new NotFoundException('Área não encontrada')
    } finally {
      this.cache = null
    }
  }

  private toOut(row: {
    id: string
    nome: string
    coords: unknown
    observacao: string | null
    createdAt: Date
  }): AreaOperacionalOut {
    return {
      id: row.id,
      nome: row.nome,
      coords_latlon: row.coords as LatLon[],
      observacao: row.observacao,
      criada_em: row.createdAt.toISOString(),
    }
  }
}
