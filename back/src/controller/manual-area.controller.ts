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
import { ManualAreasCreateDto } from '../dto/manual-area.dto'
import { ManualAreaService } from '../service/manual-area.service'

@Controller('manual-areas')
export class ManualAreaController {
  constructor(private readonly service: ManualAreaService) {}

  @Get()
  list() {
    return this.service.list()
  }

  @Post()
  create(@Body() body: ManualAreasCreateDto) {
    return this.service.create(body.areas)
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id)
  }

  @Delete()
  removeAll() {
    return this.service.removeAll()
  }
}
