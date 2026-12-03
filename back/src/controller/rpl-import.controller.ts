import {
  BadRequestException,
  Controller,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { RplImportResult, RplImportService } from '../service/rpl-import.service'

type UploadedXlsx = {
  originalname: string
  buffer: Buffer
}

@Controller('notams/rpl')
export class RplImportController {
  constructor(private readonly rplImportService: RplImportService) {}

  @Post('import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }))
  importXlsx(@UploadedFile() file?: UploadedXlsx): Promise<RplImportResult> {
    if (!file?.buffer?.length) {
      throw new BadRequestException('Envie a planilha RPL no campo "file"')
    }

    return this.rplImportService.importXlsx(file.buffer, file.originalname)
  }
}
