import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
} from '@nestjs/common'
import { AlertaService } from '../service/alerta.service'

@Controller('alertas')
export class AlertaController {
  constructor(private readonly service: AlertaService) {}

  @Get()
  status() {
    return this.service.getStatus()
  }

  @Post('verificar')
  @HttpCode(200)
  verificar(@Query('simular') simular?: string) {
    if (!simular) return this.service.verificar()
    const inicio = Date.parse(simular)
    if (!Number.isFinite(inicio)) {
      throw new BadRequestException(
        'simular deve ser uma data ISO, ex.: 2026-10-26T10:00Z',
      )
    }
    return this.service.simular(inicio)
  }

  @Post('teste')
  @HttpCode(204)
  teste() {
    return this.service.enviarTeste()
  }
}
