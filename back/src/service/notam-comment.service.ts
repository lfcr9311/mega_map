import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { PrismaService } from '../prisma/prisma.service'

export type NotamCommentOut = {
  id: string
  numero_notam: string
  autor: string
  texto: string
  criado_em: string
}

@Injectable()
export class NotamCommentService {
  constructor(private readonly prisma: PrismaService) {}

  async list(numeros?: string[]): Promise<NotamCommentOut[]> {
    const rows = await this.prisma.notamComment.findMany({
      where: numeros?.length ? { numeroNotam: { in: numeros } } : undefined,
      orderBy: { createdAt: 'asc' },
    })
    return rows.map((row) => this.toOut(row))
  }

  async create(input: {
    numero_notam: string
    autor: string
    texto: string
  }): Promise<NotamCommentOut> {
    const numero = input.numero_notam.trim().toUpperCase()
    const autor = input.autor.trim()
    const texto = input.texto.trim()
    if (!numero || !autor || !texto) {
      throw new BadRequestException('Informe NOTAM, nome e comentário.')
    }

    const row = await this.prisma.notamComment.create({
      data: { numeroNotam: numero, autor, texto },
    })
    return this.toOut(row)
  }

  async remove(id: string): Promise<void> {
    const { count } = await this.prisma.notamComment.deleteMany({
      where: { id },
    })
    if (count === 0) throw new NotFoundException('Comentário não encontrado.')
  }

  private toOut(row: {
    id: string
    numeroNotam: string
    autor: string
    texto: string
    createdAt: Date
  }): NotamCommentOut {
    return {
      id: row.id,
      numero_notam: row.numeroNotam,
      autor: row.autor,
      texto: row.texto,
      criado_em: row.createdAt.toISOString(),
    }
  }
}
