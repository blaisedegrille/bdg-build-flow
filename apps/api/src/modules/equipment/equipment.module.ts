import { Module } from '@nestjs/common';
import { CostLedgerModule } from '../cost-ledger/cost-ledger.module.js';
import { EquipmentCategoriesController, EquipmentController } from './equipment.controller.js';
import { EquipmentCategoriesService } from './equipment-categories.service.js';
import { EquipmentServiceRecords } from './equipment-service-records.service.js';
import { EquipmentStatusService } from './equipment-status.service.js';
import { EquipmentService } from './equipment.service.js';

@Module({
  imports: [CostLedgerModule],
  controllers: [EquipmentCategoriesController, EquipmentController],
  providers: [
    EquipmentCategoriesService,
    EquipmentService,
    EquipmentServiceRecords,
    EquipmentStatusService,
  ],
})
export class EquipmentModule {}
