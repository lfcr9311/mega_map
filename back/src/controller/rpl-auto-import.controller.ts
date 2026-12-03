import { Controller, Get, HttpCode, Post } from '@nestjs/common'
import { RplAutoImportService } from '../service/rpl-auto-import.service'

@Controller('rpl-auto')
export class RplAutoImportController {
  constructor(private readonly service: RplAutoImportService) {}

  @Get()
  status() {
    return this.service.getStatus()
  }

  @Post()
  @HttpCode(200)
  verificar() {
    return this.service.verificar()
  }
}
