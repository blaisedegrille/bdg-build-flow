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
  ItemResponse,
  ListResponse,
  MaterialSummary,
  Supplier,
  SupplierSummary,
} from '@buildflow/contracts';
import { RequirePermissions } from '../access-control/access.decorators.js';
import { CreateSupplierDto, SupplierQueryDto, UpdateSupplierDto } from './suppliers.dto.js';
import { SuppliersService } from './suppliers.service.js';

@ApiTags('suppliers')
@ApiBearerAuth()
@Controller('suppliers')
export class SuppliersController {
  constructor(private readonly suppliers: SuppliersService) {}

  @Get()
  @RequirePermissions('suppliers.read')
  list(@Query() query: SupplierQueryDto): Promise<ListResponse<SupplierSummary>> {
    return this.suppliers.list(query);
  }

  @Get(':id')
  @RequirePermissions('suppliers.read')
  async get(@Param('id', ParseUUIDPipe) id: string): Promise<ItemResponse<Supplier>> {
    return { data: await this.suppliers.get(id) };
  }

  @Get(':id/materials')
  @RequirePermissions('suppliers.read', 'inventory.read')
  async materials(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ListResponse<MaterialSummary & { lastPrice: string | null }>> {
    const data = await this.suppliers.materials(id);
    return { data, meta: { page: 1, pageSize: data.length, total: data.length } };
  }

  @Post()
  @RequirePermissions('suppliers.manage')
  async create(@Body() body: CreateSupplierDto): Promise<ItemResponse<Supplier>> {
    return { data: await this.suppliers.create(body) };
  }

  @Patch(':id')
  @RequirePermissions('suppliers.manage')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateSupplierDto,
  ): Promise<ItemResponse<Supplier>> {
    return { data: await this.suppliers.update(id, body) };
  }

  @Delete(':id')
  @RequirePermissions('suppliers.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.suppliers.remove(id);
  }
}
