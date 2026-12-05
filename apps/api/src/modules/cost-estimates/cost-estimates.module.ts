import { Module } from '@nestjs/common';
import { CostEstimateExportsService } from './cost-estimate-exports.service.js';
import { CostEstimatesController } from './cost-estimates.controller.js';
import { CostEstimatesService } from './cost-estimates.service.js';

@Module({
  controllers: [CostEstimatesController],
  providers: [CostEstimatesService, CostEstimateExportsService],
  exports: [CostEstimatesService],
})
export class CostEstimatesModule {}
