import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common'
import { FirRouteDto } from '../dto/fir-route.dto'
import { FirInfoService } from '../service/fir-info.service'
import { FirRouteService } from '../service/fir-route.service'
import { FirService } from '../service/fir.service'
import { WorldFirService } from '../service/world-fir.service'

@Controller('firs')
export class FirController {
  constructor(
    private readonly firService: FirService,
    private readonly worldFirService: WorldFirService,
    private readonly firInfo: FirInfoService,
    private readonly firRoute: FirRouteService,
  ) {}

  @Get()
  async findAll() {
    return this.firService.findAll()
  }

  @Get('world')
  async findWorld() {
    return this.worldFirService.findAll()
  }

  @Get('info')
  async info() {
    return this.firInfo.findAll()
  }

  @Post('route')
  @HttpCode(200)
  async route(@Body() body: FirRouteDto) {
    return this.firRoute.firsDaRota(
      body.coords,
      body.horario_decolagem,
      body.velocidade_media_kt,
    )
  }
}
