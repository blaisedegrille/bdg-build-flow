import { Module } from '@nestjs/common';
import { HealthModule } from './health/health.module.js';
import { AccessControlModule } from './modules/access-control/access-control.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { EmployeesModule } from './modules/employees/employees.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { PlatformModule } from './platform/platform.module.js';

@Module({
  // PlatformModule first: its throttler guard must run before the auth guard.
  imports: [
    PlatformModule,
    AccessControlModule,
    HealthModule,
    AuthModule,
    UsersModule,
    EmployeesModule,
  ],
})
export class AppModule {}
