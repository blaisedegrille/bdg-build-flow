import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { ItemResponse, ProjectCommercials } from '@buildflow/contracts';
import { IsOptional, IsUUID } from 'class-validator';
import { CurrentAuthUser, RequirePermissions } from '../access-control/access.decorators.js';
import type { AuthUser } from '../access-control/auth-user.js';
import { ProjectSetupService } from './project-setup.service.js';

export class CommercialsQueryDto {
  @IsOptional()
  @IsUUID()
  budgetId?: string;
}

@ApiTags('projects')
@ApiBearerAuth()
@Controller()
export class ProjectSetupController {
  constructor(private readonly setup: ProjectSetupService) {}

  /** Contract value, budget (internal) and planned materials of a project. */
  @Get('projects/:id/commercials')
  @RequirePermissions('projects.read')
  async commercials(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: CommercialsQueryDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<ProjectCommercials>> {
    return { data: await this.setup.commercials(user, id, query.budgetId) };
  }
}
