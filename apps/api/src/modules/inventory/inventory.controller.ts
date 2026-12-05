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
  InventoryMovement,
  ItemResponse,
  ListResponse,
  MaterialReservation,
  MovementBatch,
  StockRow,
  Warehouse,
} from '@buildflow/contracts';
import { CurrentAuthUser, RequirePermissions } from '../access-control/access.decorators.js';
import type { AuthUser } from '../access-control/auth-user.js';
import {
  AdjustmentDto,
  CreateReservationDto,
  IssueDto,
  MovementQueryDto,
  ReceiptDto,
  ReservationQueryDto,
  ReturnDto,
  SaveWarehouseDto,
  StockQueryDto,
  TransferDto,
  UpdateWarehouseDto,
  VersionDto,
} from './inventory.dto.js';
import { InventoryService } from './inventory.service.js';
import { ReservationsService } from './reservations.service.js';
import { WarehousesService } from './warehouses.service.js';

@ApiTags('inventory')
@ApiBearerAuth()
@Controller('warehouses')
export class WarehousesController {
  constructor(private readonly warehouses: WarehousesService) {}

  @Get()
  @RequirePermissions('inventory.read')
  async list(): Promise<ListResponse<Warehouse>> {
    const data = await this.warehouses.list();
    return { data, meta: { page: 1, pageSize: data.length, total: data.length } };
  }

  @Get(':id')
  @RequirePermissions('inventory.read')
  async get(@Param('id', ParseUUIDPipe) id: string): Promise<ItemResponse<Warehouse>> {
    return { data: await this.warehouses.get(id) };
  }

  @Post()
  @RequirePermissions('inventory.manage')
  async create(@Body() body: SaveWarehouseDto): Promise<ItemResponse<Warehouse>> {
    return { data: await this.warehouses.create(body) };
  }

  @Patch(':id')
  @RequirePermissions('inventory.manage')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateWarehouseDto,
  ): Promise<ItemResponse<Warehouse>> {
    return { data: await this.warehouses.update(id, body) };
  }

  @Delete(':id')
  @RequirePermissions('inventory.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.warehouses.remove(id);
  }
}

@ApiTags('inventory')
@ApiBearerAuth()
@Controller('inventory')
export class InventoryController {
  constructor(
    private readonly inventory: InventoryService,
    private readonly reservations: ReservationsService,
  ) {}

  @Get('stock')
  @RequirePermissions('inventory.read')
  stock(
    @Query() query: StockQueryDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ListResponse<StockRow>> {
    return this.inventory.stock(user, query);
  }

  @Get('movements')
  @RequirePermissions('inventory.read')
  movements(
    @Query() query: MovementQueryDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ListResponse<InventoryMovement>> {
    return this.inventory.movements(user, query);
  }

  @Post('receipts')
  @RequirePermissions('inventory.stock-movement')
  async receipt(
    @Body() body: ReceiptDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<MovementBatch>> {
    return { data: await this.inventory.receipt(user, body) };
  }

  @Post('issues')
  @RequirePermissions('inventory.stock-movement')
  async issue(
    @Body() body: IssueDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<MovementBatch>> {
    return { data: await this.inventory.issue(user, body) };
  }

  @Post('returns')
  @RequirePermissions('inventory.stock-movement')
  async returnFromProject(
    @Body() body: ReturnDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<MovementBatch>> {
    return { data: await this.inventory.returnFromProject(user, body) };
  }

  @Post('transfers')
  @RequirePermissions('inventory.stock-movement')
  async transfer(
    @Body() body: TransferDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<MovementBatch>> {
    return { data: await this.inventory.transfer(user, body) };
  }

  @Post('adjustments')
  @RequirePermissions('inventory.adjust')
  async adjust(
    @Body() body: AdjustmentDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<MovementBatch>> {
    return { data: await this.inventory.adjust(user, body) };
  }

  @Get('reservations')
  @RequirePermissions('inventory.read')
  listReservations(
    @Query() query: ReservationQueryDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ListResponse<MaterialReservation>> {
    return this.reservations.list(user, query);
  }

  @Post('reservations')
  @RequirePermissions('inventory.stock-movement')
  async reserve(
    @Body() body: CreateReservationDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<MaterialReservation>> {
    return { data: await this.reservations.reserve(user, body) };
  }

  @Post('reservations/:id/release')
  @RequirePermissions('inventory.stock-movement')
  async release(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: VersionDto,
    @CurrentAuthUser() user: AuthUser,
  ): Promise<ItemResponse<MaterialReservation>> {
    return { data: await this.reservations.release(user, id, body.version) };
  }
}
