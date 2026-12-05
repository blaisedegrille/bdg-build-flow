import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EmployeeEntity } from '../identity/entities/index.js';
import { EmployeesController } from './employees.controller.js';
import { EmployeeCostRatesService } from './employee-cost-rates.service.js';
import { EmployeesService } from './employees.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([EmployeeEntity])],
  controllers: [EmployeesController],
  providers: [EmployeesService, EmployeeCostRatesService],
})
export class EmployeesModule {}
