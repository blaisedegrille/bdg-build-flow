import { Module } from '@nestjs/common';
import { CostLedgerModule } from '../cost-ledger/cost-ledger.module.js';
import { WorkReportsController } from './work-reports.controller.js';
import { WorkReportsService } from './work-reports.service.js';

@Module({
  imports: [CostLedgerModule],
  controllers: [WorkReportsController],
  providers: [WorkReportsService],
})
export class WorkReportsModule {}
