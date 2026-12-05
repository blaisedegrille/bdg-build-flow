import { Module } from '@nestjs/common';
import { InvoicesController, PaymentsController } from './invoices.controller.js';
import { InvoicesService } from './invoices.service.js';
import { PaymentsService } from './payments.service.js';

@Module({
  controllers: [InvoicesController, PaymentsController],
  providers: [InvoicesService, PaymentsService],
  exports: [InvoicesService, PaymentsService],
})
export class InvoicesModule {}
