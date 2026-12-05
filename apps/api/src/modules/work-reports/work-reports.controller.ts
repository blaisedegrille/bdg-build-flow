import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type {
  ItemResponse,
  ListResponse,
  WorkReport,
  WorkReportSummary,
} from '@buildflow/contracts';
import { CurrentAuthUser, RequirePermissions } from '../access-control/access.decorators.js';
import type { AuthUser } from '../access-control/auth-user.js';
import {
  ReasonDto,
  SaveWorkReportDto,
  WorkReportQueryDto,
  WorkReportVersionDto,
} from './work-reports.dto.js';
import { WorkReportsService } from './work-reports.service.js';

@ApiTags('work-reports')
@ApiBearerAuth()
@Controller('work-reports')
export class WorkReportsController {
  constructor(private readonly reports: WorkReportsService) {}

  @Get()
  @RequirePermissions('work-reports.read')
  list(
    @CurrentAuthUser() user: AuthUser,
    @Query() q: WorkReportQueryDto,
  ): Promise<ListResponse<WorkReportSummary>> {
    return this.reports.list(user, q);
  }

  @Get(':id')
  @RequirePermissions('work-reports.read')
  async get(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ItemResponse<WorkReport>> {
    return { data: await this.reports.get(user, id) };
  }

  @Post()
  @RequirePermissions('work-reports.create')
  async create(
    @CurrentAuthUser() user: AuthUser,
    @Body() body: SaveWorkReportDto,
  ): Promise<ItemResponse<WorkReport>> {
    return { data: await this.reports.create(user, body) };
  }

  @Put(':id')
  @RequirePermissions('work-reports.create')
  async update(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveWorkReportDto,
  ): Promise<ItemResponse<WorkReport>> {
    return { data: await this.reports.update(user, id, body) };
  }

  @Delete(':id')
  @RequirePermissions('work-reports.create')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.reports.remove(user, id);
  }

  @Post(':id/submit')
  @RequirePermissions('work-reports.create')
  async submit(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: WorkReportVersionDto,
  ): Promise<ItemResponse<WorkReport>> {
    return { data: await this.reports.submit(user, id, body.version) };
  }

  @Post(':id/approve')
  @RequirePermissions('work-reports.approve')
  async approve(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: WorkReportVersionDto,
  ): Promise<ItemResponse<WorkReport>> {
    return { data: await this.reports.approve(user, id, body.version) };
  }

  @Post(':id/reject')
  @RequirePermissions('work-reports.approve')
  async reject(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReasonDto,
  ): Promise<ItemResponse<WorkReport>> {
    return { data: await this.reports.reject(user, id, body) };
  }

  @Post(':id/reopen')
  @RequirePermissions('work-reports.approve')
  async reopen(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReasonDto,
  ): Promise<ItemResponse<WorkReport>> {
    return { data: await this.reports.reopen(user, id, body) };
  }
}
