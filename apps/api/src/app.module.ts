import { Module } from '@nestjs/common';
import { HealthModule } from './health/health.module.js';
import { AccessControlModule } from './modules/access-control/access-control.module.js';
import { ActivityLogModule } from './modules/activity-log/activity-log.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { CompanyModule } from './modules/company/company.module.js';
import { CustomersModule } from './modules/customers/customers.module.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { EmployeesModule } from './modules/employees/employees.module.js';
import { FilesModule } from './modules/files/files.module.js';
import { NotesModule } from './modules/notes/notes.service.js';
import { NumberingModule } from './modules/numbering/numbering.module.js';
import { PdfModule } from './modules/pdf/pdf.module.js';
import { ProjectsModule } from './modules/projects/projects.module.js';
import { MaterialsModule } from './modules/materials/materials.module.js';
import { NormLibraryModule } from './modules/norm-library/norm-library.module.js';
import { CostEstimatesModule } from './modules/cost-estimates/cost-estimates.module.js';
import { ProjectSetupModule } from './modules/project-setup/project-setup.module.js';
import { CostLedgerModule } from './modules/cost-ledger/cost-ledger.module.js';
import { InventoryModule } from './modules/inventory/inventory.module.js';
import { EquipmentModule } from './modules/equipment/equipment.module.js';
import { WorkReportsModule } from './modules/work-reports/work-reports.module.js';
import { ExpensesModule } from './modules/expenses/expenses.module.js';
import { InvoicesModule } from './modules/invoices/invoices.module.js';
import { CalendarModule } from './modules/calendar/calendar.module.js';
import { DocumentsModule } from './modules/documents/documents.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { QuotationsModule } from './modules/quotations/quotations.module.js';
import { SuppliersModule } from './modules/suppliers/suppliers.module.js';
import { ReferenceDataModule } from './modules/reference-data/reference-data.module.js';
import { TasksModule } from './modules/tasks/tasks.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { PlatformModule } from './platform/platform.module.js';

@Module({
  imports: [
    // PlatformModule first: its throttler guard must run before the auth guard.
    PlatformModule,
    AccessControlModule,
    ActivityLogModule,
    NumberingModule,
    FilesModule,
    PdfModule,
    NotesModule,
    HealthModule,
    AuthModule,
    UsersModule,
    EmployeesModule,
    CompanyModule,
    ReferenceDataModule,
    CustomersModule,
    ProjectsModule,
    TasksModule,
    QuotationsModule,
    SuppliersModule,
    MaterialsModule,
    NormLibraryModule,
    CostEstimatesModule,
    ProjectSetupModule,
    CostLedgerModule,
    InventoryModule,
    EquipmentModule,
    WorkReportsModule,
    ExpensesModule,
    InvoicesModule,
    CalendarModule,
    DocumentsModule,
    NotificationsModule,
    ReportsModule,
    DashboardModule,
  ],
})
export class AppModule {}
