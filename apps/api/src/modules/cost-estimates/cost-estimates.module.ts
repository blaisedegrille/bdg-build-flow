import { Module } from '@nestjs/common';
import { QuotationsModule } from '../quotations/quotations.module.js';
import { CostEstimateExportsService } from './cost-estimate-exports.service.js';
import { CostEstimatesController } from './cost-estimates.controller.js';
import { CostEstimatesService } from './cost-estimates.service.js';
import { EstimateQuotationService } from './estimate-quotation.service.js';

@Module({
  imports: [QuotationsModule],
  controllers: [CostEstimatesController],
  providers: [CostEstimatesService, CostEstimateExportsService, EstimateQuotationService],
  exports: [CostEstimatesService],
})
export class CostEstimatesModule {}
