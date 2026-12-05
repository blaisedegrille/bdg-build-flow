import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type {
  EquipmentCategory,
  EquipmentDetail,
  EquipmentSummary,
  ItemResponse,
  ListResponse,
  MaintenancePlan,
  ServiceRecord,
} from '@buildflow/contracts';
import { CurrentAuthUser, RequirePermissions } from '../access-control/access.decorators.js';
import type { AuthUser } from '../access-control/auth-user.js';
import {
  AssignEquipmentDto,
  ChangeEquipmentStatusDto,
  CreateEquipmentDto,
  CreateServiceRecordDto,
  EquipmentQueryDto,
  ReturnEquipmentDto,
  SaveEquipmentCategoryDto,
  SaveMaintenancePlanDto,
  UpdateEquipmentDto,
  UpdateServiceRecordDto,
} from './equipment.dto.js';
import { EquipmentCategoriesService } from './equipment-categories.service.js';
import { EquipmentServiceRecords } from './equipment-service-records.service.js';
import { EquipmentService } from './equipment.service.js';

const all = <T>(data: T[]): ListResponse<T> => ({
  data,
  meta: { page: 1, pageSize: data.length, total: data.length },
});

@ApiTags('equipment')
@ApiBearerAuth()
@Controller('equipment-categories')
export class EquipmentCategoriesController {
  constructor(private readonly categories: EquipmentCategoriesService) {}

  @Get()
  @RequirePermissions('equipment.read')
  async list(): Promise<ListResponse<EquipmentCategory>> {
    return all(await this.categories.list());
  }

  @Post()
  @RequirePermissions('equipment.manage')
  async create(@Body() body: SaveEquipmentCategoryDto): Promise<ItemResponse<EquipmentCategory>> {
    return { data: await this.categories.save(null, body) };
  }

  @Patch(':id')
  @RequirePermissions('equipment.manage')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveEquipmentCategoryDto,
  ): Promise<ItemResponse<EquipmentCategory>> {
    return { data: await this.categories.save(id, body) };
  }

  @Delete(':id')
  @RequirePermissions('equipment.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.categories.remove(id);
  }
}

@ApiTags('equipment')
@ApiBearerAuth()
@Controller('equipment')
export class EquipmentController {
  constructor(
    private readonly equipment: EquipmentService,
    private readonly records: EquipmentServiceRecords,
  ) {}

  @Get()
  @RequirePermissions('equipment.read')
  list(
    @CurrentAuthUser() user: AuthUser,
    @Query() q: EquipmentQueryDto,
  ): Promise<ListResponse<EquipmentSummary>> {
    return this.equipment.list(user, q);
  }

  @Get('by-qr/:token')
  @RequirePermissions('equipment.read')
  async byQr(
    @CurrentAuthUser() user: AuthUser,
    @Param('token') token: string,
  ): Promise<ItemResponse<{ id: string }>> {
    return { data: await this.equipment.idByQrToken(user, token) };
  }

  @Get(':id')
  @RequirePermissions('equipment.read')
  async get(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ItemResponse<EquipmentDetail>> {
    return { data: await this.equipment.get(user, id) };
  }

  @Post()
  @RequirePermissions('equipment.manage')
  async create(
    @CurrentAuthUser() user: AuthUser,
    @Body() body: CreateEquipmentDto,
  ): Promise<ItemResponse<EquipmentDetail>> {
    return { data: await this.equipment.create(user, body) };
  }

  @Patch(':id')
  @RequirePermissions('equipment.manage')
  async update(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateEquipmentDto,
  ): Promise<ItemResponse<EquipmentDetail>> {
    return { data: await this.equipment.update(user, id, body) };
  }

  @Delete(':id')
  @RequirePermissions('equipment.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.equipment.remove(id);
  }

  @Post(':id/status')
  @RequirePermissions('equipment.manage')
  async status(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ChangeEquipmentStatusDto,
  ): Promise<ItemResponse<EquipmentDetail>> {
    return { data: await this.equipment.changeStatus(user, id, body) };
  }

  @Post(':id/assign')
  @RequirePermissions('equipment.manage')
  async assign(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AssignEquipmentDto,
  ): Promise<ItemResponse<EquipmentDetail>> {
    return { data: await this.equipment.assign(user, id, body) };
  }

  @Post(':id/transfer')
  @RequirePermissions('equipment.manage')
  async transfer(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AssignEquipmentDto,
  ): Promise<ItemResponse<EquipmentDetail>> {
    return { data: await this.equipment.transfer(user, id, body) };
  }

  @Post(':id/return')
  @RequirePermissions('equipment.manage')
  async returnItem(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReturnEquipmentDto,
  ): Promise<ItemResponse<EquipmentDetail>> {
    return { data: await this.equipment.returnItem(user, id, body) };
  }

  @Post(':id/plans')
  @RequirePermissions('equipment.manage')
  async createPlan(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveMaintenancePlanDto,
  ): Promise<ListResponse<MaintenancePlan>> {
    return all(await this.records.savePlan(id, null, body));
  }

  @Patch(':id/plans/:planId')
  @RequirePermissions('equipment.manage')
  async updatePlan(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() body: SaveMaintenancePlanDto,
  ): Promise<ListResponse<MaintenancePlan>> {
    return all(await this.records.savePlan(id, planId, body));
  }

  @Delete(':id/plans/:planId')
  @RequirePermissions('equipment.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  async removePlan(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('planId', ParseUUIDPipe) planId: string,
  ): Promise<void> {
    await this.records.removePlan(id, planId);
  }

  @Post(':id/service-records')
  @RequirePermissions('equipment.manage')
  async createRecord(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CreateServiceRecordDto,
  ): Promise<ItemResponse<ServiceRecord>> {
    return { data: await this.records.create(user, id, body) };
  }

  @Patch(':id/service-records/:recordId')
  @RequirePermissions('equipment.manage')
  async updateRecord(
    @CurrentAuthUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('recordId', ParseUUIDPipe) recordId: string,
    @Body() body: UpdateServiceRecordDto,
  ): Promise<ItemResponse<ServiceRecord>> {
    return { data: await this.records.update(user, id, recordId, body) };
  }
}
