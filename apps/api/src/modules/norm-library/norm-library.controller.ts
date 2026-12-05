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
import {
  type EquipmentRateCard,
  type ItemResponse,
  type LaborCategory,
  type ListResponse,
  type WorkCategory,
  type WorkItemTemplate,
  type WorkItemTemplateSummary,
  hasPermission,
} from '@buildflow/contracts';
import { CurrentAuthUser, RequirePermissions } from '../access-control/access.decorators.js';
import type { AuthUser } from '../access-control/auth-user.js';
import {
  AddLaborRateDto,
  SaveEquipmentRateCardDto,
  SaveLaborCategoryDto,
  SaveWorkCategoryDto,
  SaveWorkItemTemplateDto,
  TemplateQueryDto,
} from './norm-library.dto.js';
import { NormLibraryService } from './norm-library.service.js';

const all = <T>(data: T[]): ListResponse<T> => ({
  data,
  meta: { page: 1, pageSize: data.length, total: data.length },
});

/** Rates are internal costs: only users who may see internal costs get them. */
const seesRates = (user: AuthUser): boolean =>
  hasPermission(user.permissions, 'cost-estimation.view-internal');

@ApiTags('norm-library')
@ApiBearerAuth()
@Controller('labor-categories')
export class LaborCategoriesController {
  constructor(private readonly library: NormLibraryService) {}

  @Get()
  @RequirePermissions('cost-estimation.read')
  async list(@CurrentAuthUser() user: AuthUser): Promise<ListResponse<LaborCategory>> {
    return all(await this.library.laborCategories(seesRates(user)));
  }

  @Post()
  @RequirePermissions('cost-estimation.manage-library')
  async create(@Body() body: SaveLaborCategoryDto): Promise<ItemResponse<LaborCategory>> {
    return { data: await this.library.saveLaborCategory(null, body) };
  }

  @Patch(':id')
  @RequirePermissions('cost-estimation.manage-library')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveLaborCategoryDto,
  ): Promise<ItemResponse<LaborCategory>> {
    return { data: await this.library.saveLaborCategory(id, body) };
  }

  @Post(':id/rates')
  @RequirePermissions('cost-estimation.manage-library', 'cost-estimation.view-internal')
  async addRate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AddLaborRateDto,
  ): Promise<ItemResponse<LaborCategory>> {
    return { data: await this.library.addLaborRate(id, body) };
  }

  @Delete(':id/rates/:rateId')
  @RequirePermissions('cost-estimation.manage-library', 'cost-estimation.view-internal')
  async removeRate(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('rateId', ParseUUIDPipe) rateId: string,
  ): Promise<ItemResponse<LaborCategory>> {
    return { data: await this.library.removeLaborRate(id, rateId) };
  }
}

@ApiTags('norm-library')
@ApiBearerAuth()
@Controller('equipment-rate-cards')
export class EquipmentRateCardsController {
  constructor(private readonly library: NormLibraryService) {}

  @Get()
  @RequirePermissions('cost-estimation.read')
  async list(@CurrentAuthUser() user: AuthUser): Promise<ListResponse<EquipmentRateCard>> {
    return all(await this.library.rateCards(seesRates(user)));
  }

  @Post()
  @RequirePermissions('cost-estimation.manage-library', 'cost-estimation.view-internal')
  async create(@Body() body: SaveEquipmentRateCardDto): Promise<ItemResponse<EquipmentRateCard>> {
    return { data: await this.library.saveRateCard(null, body) };
  }

  @Patch(':id')
  @RequirePermissions('cost-estimation.manage-library', 'cost-estimation.view-internal')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveEquipmentRateCardDto,
  ): Promise<ItemResponse<EquipmentRateCard>> {
    return { data: await this.library.saveRateCard(id, body) };
  }
}

@ApiTags('norm-library')
@ApiBearerAuth()
@Controller('work-categories')
export class WorkCategoriesController {
  constructor(private readonly library: NormLibraryService) {}

  @Get()
  @RequirePermissions('cost-estimation.read')
  async list(): Promise<ListResponse<WorkCategory>> {
    return all(await this.library.workCategories());
  }

  @Post()
  @RequirePermissions('cost-estimation.manage-library')
  async create(@Body() body: SaveWorkCategoryDto): Promise<ItemResponse<WorkCategory>> {
    return { data: await this.library.saveWorkCategory(null, body) };
  }

  @Patch(':id')
  @RequirePermissions('cost-estimation.manage-library')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveWorkCategoryDto,
  ): Promise<ItemResponse<WorkCategory>> {
    return { data: await this.library.saveWorkCategory(id, body) };
  }

  @Delete(':id')
  @RequirePermissions('cost-estimation.manage-library')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.library.removeWorkCategory(id);
  }
}

@ApiTags('norm-library')
@ApiBearerAuth()
@Controller('work-item-templates')
export class WorkItemTemplatesController {
  constructor(private readonly library: NormLibraryService) {}

  @Get()
  @RequirePermissions('cost-estimation.read')
  list(@Query() query: TemplateQueryDto): Promise<ListResponse<WorkItemTemplateSummary>> {
    return this.library.templates(query);
  }

  @Get(':id')
  @RequirePermissions('cost-estimation.read')
  async get(@Param('id', ParseUUIDPipe) id: string): Promise<ItemResponse<WorkItemTemplate>> {
    return { data: await this.library.template(id) };
  }

  @Post()
  @RequirePermissions('cost-estimation.manage-library')
  async create(@Body() body: SaveWorkItemTemplateDto): Promise<ItemResponse<WorkItemTemplate>> {
    return { data: await this.library.saveTemplate(null, body) };
  }

  @Patch(':id')
  @RequirePermissions('cost-estimation.manage-library')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveWorkItemTemplateDto,
  ): Promise<ItemResponse<WorkItemTemplate>> {
    return { data: await this.library.saveTemplate(id, body) };
  }

  @Delete(':id')
  @RequirePermissions('cost-estimation.manage-library')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.library.removeTemplate(id);
  }
}
