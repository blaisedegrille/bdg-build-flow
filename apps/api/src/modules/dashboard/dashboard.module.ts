import { Controller, Get, Module } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { DashboardSummary, ItemResponse } from '@buildflow/contracts';
import { AuthenticatedOnly, CurrentAuthUser } from '../access-control/access.decorators.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { CalendarModule } from '../calendar/calendar.module.js';
import { TasksModule } from '../tasks/tasks.module.js';
import { DashboardService } from './dashboard.service.js';

@ApiTags('dashboard')
@ApiBearerAuth()
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  /** Every signed-in user has a start page; its parts follow their permissions. */
  @Get()
  @AuthenticatedOnly()
  async summary(@CurrentAuthUser() user: AuthUser): Promise<ItemResponse<DashboardSummary>> {
    return { data: await this.dashboard.summary(user) };
  }
}

@Module({
  imports: [TasksModule, CalendarModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
