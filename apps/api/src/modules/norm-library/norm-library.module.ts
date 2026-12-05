import { Module } from '@nestjs/common';
import {
  EquipmentRateCardsController,
  LaborCategoriesController,
  WorkCategoriesController,
  WorkItemTemplatesController,
} from './norm-library.controller.js';
import { NormLibraryService } from './norm-library.service.js';

@Module({
  controllers: [
    LaborCategoriesController,
    EquipmentRateCardsController,
    WorkCategoriesController,
    WorkItemTemplatesController,
  ],
  providers: [NormLibraryService],
  exports: [NormLibraryService],
})
export class NormLibraryModule {}
