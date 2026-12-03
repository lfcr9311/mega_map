import { Module } from '@nestjs/common'
import { NavDataService } from './nav-data.service'

@Module({
  providers: [NavDataService],
  exports: [NavDataService],
})
export class NavDataModule {}
