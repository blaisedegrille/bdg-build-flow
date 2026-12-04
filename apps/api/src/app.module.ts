import { Module } from '@nestjs/common';
import { HealthModule } from './health/health.module.js';
import { AccessControlModule } from './modules/access-control/access-control.module.js';
import { ActivityLogModule } from './modules/activity-log/activity-log.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { CompanyModule } from './modules/company/company.module.js';
import { EmployeesModule } from './modules/employees/employees.module.js';
import { FilesModule } from './modules/files/files.module.js';
import { NumberingModule } from './modules/numbering/numbering.module.js';
import { ReferenceDataModule } from './modules/reference-data/reference-data.module.js';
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
    HealthModule,
    AuthModule,
    UsersModule,
    EmployeesModule,
    CompanyModule,
    ReferenceDataModule,
  ],
})
export class AppModule {}
