import {
  BadRequestException,
  Controller,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { KmlAreaModel } from '../models/notams/kml-area.model'
import { KmlService } from '../service/kml.service'

type UploadedKml = {
  originalname: string
  buffer: Buffer
}

@Controller('kml')
export class KmlController {
  constructor(private readonly kmlService: KmlService) {}

  @Post('areas')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }))
  parseAreas(@UploadedFile() file?: UploadedKml): KmlAreaModel[] {
    if (!file?.buffer?.length) {
      throw new BadRequestException('Envie o arquivo KML no campo "file"')
    }

    return this.kmlService.parseAreas(file.buffer.toString('utf-8'))
  }
}
