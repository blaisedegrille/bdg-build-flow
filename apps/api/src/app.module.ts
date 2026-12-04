import { Module } from '@nestjs/common';
import { HealthModule } from './health/health.module.js';
import { PlatformModule } from './platform/platform.module.js';

@Module({
  imports: [PlatformModule, HealthModule],
})
export class AppModule {}
