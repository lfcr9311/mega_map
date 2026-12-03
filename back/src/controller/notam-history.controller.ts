import { Controller, Get, Post, Query } from '@nestjs/common'
import { NotamHistoryService } from '../service/notam-history.service'

@Controller('notams/history')
export class NotamHistoryController {
  constructor(private readonly service: NotamHistoryService) {}

  @Get()
  consultar(@Query('de') de: string, @Query('ate') ate?: string) {
    return this.service.consultar(de, ate ?? de)
  }

  @Post()
  async registrar() {
    return { novos: await this.service.registrar() }
  }
}
