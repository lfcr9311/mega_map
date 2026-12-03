import { Module } from '@nestjs/common'
import { NavDataModule } from '../data/nav-data.module'
import { NotamsModule } from '../../modules/notam.module'
import { AvoidFirsService } from './avoid-firs.service'
import { PlannerController } from './planner.controller'
import { RouteWorkerService } from './route-worker.service'

@Module({
  imports: [NavDataModule, NotamsModule],
  controllers: [PlannerController],
  providers: [RouteWorkerService, AvoidFirsService],
})
export class PlannerModule {}
