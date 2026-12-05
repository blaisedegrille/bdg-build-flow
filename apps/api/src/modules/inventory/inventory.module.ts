import { Module } from '@nestjs/common';
import { CostLedgerModule } from '../cost-ledger/cost-ledger.module.js';
import { MaterialsModule } from '../materials/materials.module.js';
import { InventoryController, WarehousesController } from './inventory.controller.js';
import { InventoryService } from './inventory.service.js';
import { ReservationsService } from './reservations.service.js';
import { WarehousesService } from './warehouses.service.js';

@Module({
  imports: [CostLedgerModule, MaterialsModule],
  controllers: [WarehousesController, InventoryController],
  providers: [WarehousesService, InventoryService, ReservationsService],
  exports: [InventoryService],
})
export class InventoryModule {}
