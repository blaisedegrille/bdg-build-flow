import { Controller, Get, Post } from '@nestjs/common';
import { DiscoveryModule, DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { HealthController } from '../../health/health.controller.js';
import { AuthController } from '../auth/auth.controller.js';
import { EmployeesController } from '../employees/employees.controller.js';
import { ActivityLogController } from '../activity-log/activity-log.controller.js';
import { CompanyController } from '../company/company.controller.js';
import { CustomersController } from '../customers/customers.controller.js';
import { CostEstimatesController } from '../cost-estimates/cost-estimates.controller.js';
import { DashboardController } from '../dashboard/dashboard.module.js';
import { ProjectsController } from '../projects/projects.controller.js';
import { ProjectSetupController } from '../project-setup/project-setup.controller.js';
import { CostLedgerController } from '../cost-ledger/cost-ledger.controller.js';
import {
  EquipmentCategoriesController,
  EquipmentController,
} from '../equipment/equipment.controller.js';
import { InventoryController, WarehousesController } from '../inventory/inventory.controller.js';
import { WorkReportsController } from '../work-reports/work-reports.controller.js';
import { ExpensesController } from '../expenses/expenses.controller.js';
import { CalendarController } from '../calendar/calendar.controller.js';
import { DocumentsController } from '../documents/documents.controller.js';
import { NotificationsController } from '../notifications/notifications.controller.js';
import { ReportsController } from '../reports/reports.controller.js';
import { InvoicesController, PaymentsController } from '../invoices/invoices.controller.js';
import {
  MaterialCategoriesController,
  MaterialsController,
} from '../materials/materials.controller.js';
import {
  EquipmentRateCardsController,
  LaborCategoriesController,
  WorkCategoriesController,
  WorkItemTemplatesController,
} from '../norm-library/norm-library.controller.js';
import { QuotationsController } from '../quotations/quotations.controller.js';
import { SuppliersController } from '../suppliers/suppliers.controller.js';
import { TasksController } from '../tasks/tasks.controller.js';
import { ReferenceDataController } from '../reference-data/reference-data.controller.js';
import { UsersController } from '../users/users.controller.js';
import { Public, RequirePermissions } from './access.decorators.js';
import { findUnprotectedRoutes } from './route-access-audit.js';

@Controller('demo')
class DemoController {
  @Get('open')
  @Public()
  open(): void {}

  @Post('forgotten')
  forgotten(): void {}

  @Get('guarded')
  @RequirePermissions('projects.read')
  guarded(): void {}

  helper(): void {}
}

@Controller('all')
@Public()
class ClassLevelController {
  @Get()
  list(): void {}
}

async function unprotected(
  ...controllers: (new (...args: never[]) => unknown)[]
): Promise<string[]> {
  const moduleRef = await Test.createTestingModule({ imports: [DiscoveryModule], controllers })
    .useMocker(() => ({}))
    .compile();
  return findUnprotectedRoutes(
    moduleRef.get(DiscoveryService),
    new MetadataScanner(),
    new Reflector(),
  );
}

describe('findUnprotectedRoutes', () => {
  it('reports route handlers without a rule, honouring class-level rules', async () => {
    await expect(unprotected(DemoController, ClassLevelController)).resolves.toEqual([
      'DemoController.forgotten',
    ]);
  });

  it('finds no unprotected route in the application controllers', async () => {
    await expect(
      unprotected(
        HealthController,
        AuthController,
        UsersController,
        EmployeesController,
        CompanyController,
        ReferenceDataController,
        ActivityLogController,
        CustomersController,
        ProjectsController,
        TasksController,
        QuotationsController,
        SuppliersController,
        MaterialCategoriesController,
        MaterialsController,
        LaborCategoriesController,
        EquipmentRateCardsController,
        WorkCategoriesController,
        WorkItemTemplatesController,
        CostEstimatesController,
        ProjectSetupController,
        CostLedgerController,
        InventoryController,
        WarehousesController,
        EquipmentController,
        EquipmentCategoriesController,
        WorkReportsController,
        ExpensesController,
        InvoicesController,
        PaymentsController,
        CalendarController,
        DocumentsController,
        NotificationsController,
        ReportsController,
        DashboardController,
      ),
    ).resolves.toEqual([]);
  });
});
