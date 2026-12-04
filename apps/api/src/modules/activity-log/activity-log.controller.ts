import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { ActivityLogEntry, ListResponse } from '@buildflow/contracts';
import { IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { PageQueryDto } from '../../common/pagination/page-query.dto.js';
import { RequirePermissions } from '../access-control/access.decorators.js';
import { ActivityLogService } from './activity-log.service.js';

export class ActivityQueryDto extends PageQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(50)
  @Matches(/^[a-z][a-z_-]*$/)
  entityType?: string;

  @IsOptional()
  @IsUUID()
  entityId?: string;

  @IsOptional()
  @IsUUID()
  actorId?: string;

  @IsOptional()
  @IsUUID()
  projectId?: string;
}

@ApiTags('activity-log')
@ApiBearerAuth()
@Controller('activity-log')
export class ActivityLogController {
  constructor(private readonly activity: ActivityLogService) {}

  @Get()
  @RequirePermissions('activity-log.read')
  list(@Query() query: ActivityQueryDto): Promise<ListResponse<ActivityLogEntry>> {
    return this.activity.list(query);
  }
}
