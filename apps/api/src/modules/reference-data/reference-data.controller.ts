import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type {
  ItemResponse,
  ListResponse,
  ProjectStatus,
  Unit,
  VatRate,
} from '@buildflow/contracts';
import { IsIn, IsOptional } from 'class-validator';
import { AuthenticatedOnly, RequirePermissions } from '../access-control/access.decorators.js';
import {
  CreateProjectStatusDto,
  CreateUnitDto,
  CreateVatRateDto,
  UpdateProjectStatusDto,
  UpdateUnitDto,
  UpdateVatRateDto,
} from './reference-data.dto.js';
import { ReferenceDataService } from './reference-data.service.js';

export class ReferenceQueryDto {
  /** `all` includes inactive records (for the settings pages). */
  @IsOptional()
  @IsIn(['active', 'all'])
  include?: 'active' | 'all';
}

const all = <T>(data: T[]): ListResponse<T> => ({
  data,
  meta: { page: 1, pageSize: data.length, total: data.length },
});

/** Lists are readable by every signed-in user (forms need them); changes need settings.manage. */
@ApiTags('reference-data')
@ApiBearerAuth()
@Controller()
export class ReferenceDataController {
  constructor(private readonly reference: ReferenceDataService) {}

  @Get('units')
  @AuthenticatedOnly()
  async units(@Query() q: ReferenceQueryDto): Promise<ListResponse<Unit>> {
    return all(await this.reference.list<Unit>('units', q.include !== 'all'));
  }

  @Post('units')
  @RequirePermissions('settings.manage')
  async createUnit(@Body() body: CreateUnitDto): Promise<ItemResponse<Unit>> {
    return { data: await this.reference.createUnit(body) };
  }

  @Patch('units/:id')
  @RequirePermissions('settings.manage')
  async updateUnit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateUnitDto,
  ): Promise<ItemResponse<Unit>> {
    return { data: await this.reference.updateUnit(id, body) };
  }

  @Get('vat-rates')
  @AuthenticatedOnly()
  async vatRates(@Query() q: ReferenceQueryDto): Promise<ListResponse<VatRate>> {
    return all(await this.reference.list<VatRate>('vat_rates', q.include !== 'all'));
  }

  @Post('vat-rates')
  @RequirePermissions('settings.manage')
  async createVatRate(@Body() body: CreateVatRateDto): Promise<ItemResponse<VatRate>> {
    return { data: await this.reference.createVatRate(body) };
  }

  @Patch('vat-rates/:id')
  @RequirePermissions('settings.manage')
  async updateVatRate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateVatRateDto,
  ): Promise<ItemResponse<VatRate>> {
    return { data: await this.reference.updateVatRate(id, body) };
  }

  @Get('project-statuses')
  @AuthenticatedOnly()
  async projectStatuses(@Query() q: ReferenceQueryDto): Promise<ListResponse<ProjectStatus>> {
    return all(await this.reference.list<ProjectStatus>('project_statuses', q.include !== 'all'));
  }

  @Post('project-statuses')
  @RequirePermissions('settings.manage')
  async createProjectStatus(
    @Body() body: CreateProjectStatusDto,
  ): Promise<ItemResponse<ProjectStatus>> {
    return { data: await this.reference.createProjectStatus(body) };
  }

  @Patch('project-statuses/:id')
  @RequirePermissions('settings.manage')
  async updateProjectStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateProjectStatusDto,
  ): Promise<ItemResponse<ProjectStatus>> {
    return { data: await this.reference.updateProjectStatus(id, body) };
  }
}
