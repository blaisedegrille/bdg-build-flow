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
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type {
  ItemResponse,
  ListResponse,
  Material,
  MaterialCategory,
  MaterialPrice,
  MaterialSummary,
} from '@buildflow/contracts';
import { RequirePermissions } from '../access-control/access.decorators.js';
import {
  CreateMaterialDto,
  MaterialQueryDto,
  RecordMaterialPriceDto,
  SaveMaterialCategoryDto,
  SupplierMaterialDto,
  UpdateMaterialDto,
} from './materials.dto.js';
import { MaterialsService } from './materials.service.js';

const all = <T>(data: T[]): ListResponse<T> => ({
  data,
  meta: { page: 1, pageSize: data.length, total: data.length },
});

@ApiTags('materials')
@ApiBearerAuth()
@Controller('material-categories')
export class MaterialCategoriesController {
  constructor(private readonly materials: MaterialsService) {}

  @Get()
  @RequirePermissions('inventory.read')
  async list(): Promise<ListResponse<MaterialCategory>> {
    return all(await this.materials.categories());
  }

  @Post()
  @RequirePermissions('inventory.manage')
  async create(@Body() body: SaveMaterialCategoryDto): Promise<ItemResponse<MaterialCategory>> {
    return { data: await this.materials.saveCategory(null, body) };
  }

  @Patch(':id')
  @RequirePermissions('inventory.manage')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveMaterialCategoryDto,
  ): Promise<ItemResponse<MaterialCategory>> {
    return { data: await this.materials.saveCategory(id, body) };
  }

  @Delete(':id')
  @RequirePermissions('inventory.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.materials.removeCategory(id);
  }
}

@ApiTags('materials')
@ApiBearerAuth()
@Controller('materials')
export class MaterialsController {
  constructor(private readonly materials: MaterialsService) {}

  @Get()
  @RequirePermissions('inventory.read')
  list(@Query() query: MaterialQueryDto): Promise<ListResponse<MaterialSummary>> {
    return this.materials.list(query);
  }

  @Get(':id')
  @RequirePermissions('inventory.read')
  async get(@Param('id', ParseUUIDPipe) id: string): Promise<ItemResponse<Material>> {
    return { data: await this.materials.get(id) };
  }

  @Post()
  @RequirePermissions('inventory.manage')
  async create(@Body() body: CreateMaterialDto): Promise<ItemResponse<Material>> {
    return { data: await this.materials.create(body) };
  }

  @Patch(':id')
  @RequirePermissions('inventory.manage')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateMaterialDto,
  ): Promise<ItemResponse<Material>> {
    return { data: await this.materials.update(id, body) };
  }

  @Get(':id/prices')
  @RequirePermissions('inventory.read')
  async prices(@Param('id', ParseUUIDPipe) id: string): Promise<ListResponse<MaterialPrice>> {
    return all(await this.materials.prices(id));
  }

  @Post(':id/prices')
  @RequirePermissions('inventory.manage')
  async recordPrice(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RecordMaterialPriceDto,
  ): Promise<ItemResponse<Material>> {
    return { data: await this.materials.recordPrice(id, body) };
  }

  @Put(':id/suppliers/:supplierId')
  @RequirePermissions('inventory.manage')
  async saveSupplier(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('supplierId', ParseUUIDPipe) supplierId: string,
    @Body() body: SupplierMaterialDto,
  ): Promise<ItemResponse<Material>> {
    return { data: await this.materials.saveSupplierLink(id, supplierId, body) };
  }

  @Delete(':id/suppliers/:supplierId')
  @RequirePermissions('inventory.manage')
  async removeSupplier(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('supplierId', ParseUUIDPipe) supplierId: string,
  ): Promise<ItemResponse<Material>> {
    return { data: await this.materials.removeSupplierLink(id, supplierId) };
  }
}
