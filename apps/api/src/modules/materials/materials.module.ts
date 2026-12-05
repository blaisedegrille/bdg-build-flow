import { Module } from '@nestjs/common';
import { MaterialCategoriesController, MaterialsController } from './materials.controller.js';
import { MaterialsService } from './materials.service.js';

@Module({
  controllers: [MaterialCategoriesController, MaterialsController],
  providers: [MaterialsService],
  exports: [MaterialsService],
})
export class MaterialsModule {}
