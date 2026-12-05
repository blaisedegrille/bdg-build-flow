import { Module } from '@nestjs/common';
import { CostLedgerModule } from '../cost-ledger/cost-ledger.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { InvoicesModule } from '../invoices/invoices.module.js';
import { ExpensesController } from './expenses.controller.js';
import { ExpensesService } from './expenses.service.js';

@Module({
  imports: [CostLedgerModule, InventoryModule, InvoicesModule],
  controllers: [ExpensesController],
  providers: [ExpensesService],
})
export class ExpensesModule {}
