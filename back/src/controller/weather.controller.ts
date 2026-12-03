import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Res,
} from '@nestjs/common'
import type { Response } from 'express'
import { WeatherTileService } from '../service/weather-tile.service'

@Controller('weather')
export class WeatherController {
  constructor(private readonly service: WeatherTileService) {}

  @Get('status')
  status() {
    return this.service.status()
  }

  @Post('retomar')
  @HttpCode(204)
  retomar() {
    return this.service.retomar()
  }

  @Get('tile/:campo/:horario/:z/:x/:y.png')
  async tile(
    @Param('campo') campo: string,
    @Param('horario') horario: string,
    @Param('z', ParseIntPipe) z: number,
    @Param('x', ParseIntPipe) x: number,
    @Param('y', ParseIntPipe) y: number,
    @Res() res: Response,
  ) {
    const resultado = await this.service.tile(campo, horario, z, x, y)
    res.setHeader('Content-Type', 'image/png')
    res.setHeader('X-Tempo-Origem', resultado.origem)
    if (resultado.motivo)
      res.setHeader('X-Tempo-Motivo', encodeURIComponent(resultado.motivo))
    res.setHeader(
      'Cache-Control',
      resultado.origem === 'vazio'
        ? 'public, max-age=60'
        : resultado.imutavel
          ? 'public, max-age=604800, immutable'
          : 'public, max-age=600',
    )
    res.send(resultado.png)
  }
}
