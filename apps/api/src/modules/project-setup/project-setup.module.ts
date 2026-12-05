import { Module } from '@nestjs/common';
import { CostLedgerModule } from '../cost-ledger/cost-ledger.module.js';
import { InvoicesModule } from '../invoices/invoices.module.js';
import { ProjectsModule } from '../projects/projects.module.js';
import { ProjectSetupController } from './project-setup.controller.js';
import { ProjectSetupService } from './project-setup.service.js';

@Module({
  imports: [ProjectsModule, CostLedgerModule, InvoicesModule],
  controllers: [ProjectSetupController],
  providers: [ProjectSetupService],
  exports: [ProjectSetupService],
})
export class ProjectSetupModule {}
