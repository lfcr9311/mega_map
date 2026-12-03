import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common'
import { NotamCommentInDto } from '../dto/notam-comment.dto'
import { NotamCommentService } from '../service/notam-comment.service'

@Controller('notam-comments')
export class NotamCommentController {
  constructor(private readonly service: NotamCommentService) {}

  @Get()
  list(@Query('numeros') numeros?: string) {
    return this.service.list(
      numeros
        ?.split(',')
        .map((n) => n.trim().toUpperCase())
        .filter(Boolean),
    )
  }

  @Post()
  create(@Body() body: NotamCommentInDto) {
    return this.service.create(body)
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id)
  }
}
