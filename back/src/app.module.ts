import { Module } from '@nestjs/common'
import { NotamsModule } from './modules/notam.module'
import { PlannerModule } from './nav/planner/planner.module'
import { PrismaModule } from './prisma/prisma.module'

@Module({
  imports: [PrismaModule, NotamsModule, PlannerModule],
})
export class AppModule {}
