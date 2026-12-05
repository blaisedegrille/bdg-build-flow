/**
 * Boots the full app against a real PostgreSQL 18 test database for e2e tests:
 * applies every migration as the owner role, then starts AppModule with the same
 * HTTP setup as production.
 *
 * Requires TEST_DATABASE_URL (owner role of a throwaway database), e.g. the
 * `buildflow_test` database from deploy/compose.dev.yaml.
 */
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { validateDatabaseEnv } from '../../src/config/env.js';
import { buildDataSourceOptions } from '../../src/database/database.options.js';

export interface TestApp {
  app: NestExpressApplication;
  /** Owner-role connection for assertions and test data setup. */
  db: DataSource;
  close(): Promise<void>;
}

export function testDatabaseUrl(): string {
  const url = process.env['TEST_DATABASE_URL'];
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL is not set. Start the dev database (pnpm db:up) and set it, e.g. ' +
        'TEST_DATABASE_URL=postgres://buildflow_owner:buildflow_owner@localhost:5433/buildflow_test',
    );
  }
  return url;
}

/** A provider replaced in the test app, e.g. the PDF renderer (no Chromium in CI). */
export interface ProviderOverride {
  provide: unknown;
  useValue: unknown;
}

export async function createTestApp(
  env: Record<string, string> = {},
  overrides: ProviderOverride[] = [],
): Promise<TestApp> {
  const url = testDatabaseUrl();
  Object.assign(process.env, {
    NODE_ENV: 'test',
    DATABASE_URL: url,
    MIGRATION_DATABASE_URL: url,
    LOG_LEVEL: 'silent',
    LOG_PRETTY: 'false',
    JWT_SECRET: 'test-secret-that-is-at-least-32-characters',
    COOKIE_SECURE: 'false',
    ...env,
  });

  const db = new DataSource(buildDataSourceOptions(validateDatabaseEnv(process.env), 'migration'));
  await db.initialize();
  await db.runMigrations({ transaction: 'each' });

  const builder = Test.createTestingModule({ imports: [AppModule] });
  for (const o of overrides) builder.overrideProvider(o.provide).useValue(o.useValue);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bufferLogs: true });
  configureApp(app);
  await app.init();

  return {
    app,
    db,
    async close() {
      await app.close();
      await db.destroy();
    },
  };
}

/** First row of a query result, failing loudly if there is none. */
export function first<T>(rows: T[]): T {
  const row = rows[0];
  if (row === undefined) throw new Error('Query returned no rows');
  return row;
}
