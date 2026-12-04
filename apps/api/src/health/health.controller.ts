import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { InjectDataSource } from '@nestjs/typeorm';
import type { HealthStatus } from '@buildflow/contracts';
import type { Response } from 'express';
import { DataSource } from 'typeorm';
import { APP_VERSION } from '../app-version.js';
import { Public } from '../modules/access-control/access.decorators.js';

/**
 * Liveness and readiness check for nginx, Docker and monitoring.
 * Returns 200 when the database answers, otherwise 503 with the same body shape.
 * It is public and reveals nothing beyond the version and component status.
 */
@ApiTags('health')
@SkipThrottle()
@Public()
@Controller('health')
export class HealthController {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  @Get()
  @ApiOkResponse({ description: 'API and database are up.' })
  @ApiServiceUnavailableResponse({ description: 'The database is unreachable.' })
  async check(@Res({ passthrough: true }) res: Response): Promise<HealthStatus> {
    const database = await this.pingDatabase();
    if (database === 'down') res.status(HttpStatus.SERVICE_UNAVAILABLE);
    return {
      status: database === 'up' ? 'ok' : 'degraded',
      version: APP_VERSION,
      checks: { database },
    };
  }

  private async pingDatabase(): Promise<'up' | 'down'> {
    try {
      await this.dataSource.query('SELECT 1');
      return 'up';
    } catch {
      return 'down';
    }
  }
}
