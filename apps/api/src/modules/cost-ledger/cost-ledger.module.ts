import { Module } from '@nestjs/common';
import { CostLedgerController } from './cost-ledger.controller.js';
import { CostLedgerService } from './cost-ledger.service.js';

@Module({
  controllers: [CostLedgerController],
  providers: [CostLedgerService],
  exports: [CostLedgerService],
})
export class CostLedgerModule {}
