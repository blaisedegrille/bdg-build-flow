import { VersioningType } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { API_PREFIX, API_VERSION } from '@buildflow/contracts';
import helmet from 'helmet';
import { APP_VERSION } from './app-version.js';
import { AppConfig } from './config/app-config.js';

export const SWAGGER_PATH = `${API_PREFIX}/docs`;

/**
 * HTTP setup shared by main.ts and the e2e tests, so tests exercise the same app as
 * production: every endpoint lives under /api/v1/..., behind the same headers.
 */
export function configureApp(app: NestExpressApplication): void {
  const { env } = app.get(AppConfig);

  // Correct client IPs behind nginx, for rate limiting and audit logs.
  app.set(
    'trust proxy',
    env.TRUST_PROXY.split(',').map((s) => s.trim()),
  );
  // Security headers; also removes X-Powered-By.
  app.use(helmet());
  app.setGlobalPrefix(API_PREFIX);
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: API_VERSION });
  app.enableShutdownHooks();

  if (env.SWAGGER_ENABLED) {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('BuildFlow API')
        .setDescription(
          'Errors use RFC 9457 problem details (application/problem+json). ' +
            'Decimal values (money, quantities, rates) are sent as strings.',
        )
        .setVersion(APP_VERSION)
        .addBearerAuth()
        .build(),
    );
    SwaggerModule.setup(SWAGGER_PATH, app, document, {
      jsonDocumentUrl: `${SWAGGER_PATH}/openapi.json`,
    });
  }
}
