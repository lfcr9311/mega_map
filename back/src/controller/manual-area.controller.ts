import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common'
import {
  ManualAreaAtivaDto,
  ManualAreasCreateDto,
} from '../dto/manual-area.dto'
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

  @Patch(':id')
  setAtiva(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ManualAreaAtivaDto,
  ) {
    return this.service.setAtiva(id, body.ativa)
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
