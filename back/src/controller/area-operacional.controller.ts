import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common'
import { AreasOperacionaisCreateDto } from '../dto/area-operacional.dto'
import { AreaOperacionalService } from '../service/area-operacional.service'

@Controller('operational-areas')
export class AreaOperacionalController {
  constructor(private readonly service: AreaOperacionalService) {}

  @Get()
  list() {
    return this.service.list()
  }

  @Post()
  create(@Body() body: AreasOperacionaisCreateDto) {
    return this.service.create(body.areas)
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id)
  }
}
