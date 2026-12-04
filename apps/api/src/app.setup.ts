import { type INestApplication, VersioningType } from '@nestjs/common';
import { API_PREFIX, API_VERSION } from '@buildflow/contracts';

/**
 * HTTP setup shared by main.ts and the e2e tests, so tests exercise the same
 * routes as production: every endpoint lives under /api/v1/...
 */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix(API_PREFIX);
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: API_VERSION });
  app.enableShutdownHooks();
}
