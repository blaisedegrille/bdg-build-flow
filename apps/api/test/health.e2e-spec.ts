/**
 * End-to-end check against a real PostgreSQL 18 database:
 * runs every migration, boots the full app and calls the health endpoint.
 *
 * Requires TEST_DATABASE_URL (owner role of a throwaway database), e.g. the
 * `buildflow_test` database from deploy/compose.dev.yaml.
 */
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { validateEnv } from '../src/config/env.js';
import { buildDataSourceOptions } from '../src/database/database.options.js';

const url = process.env['TEST_DATABASE_URL'];
if (!url) {
  throw new Error(
    'TEST_DATABASE_URL is not set. Start the dev database (pnpm db:up) and set it, e.g. ' +
      'TEST_DATABASE_URL=postgres://buildflow_owner:buildflow_owner@localhost:5433/buildflow_test',
  );
}

/** First row of a query result, failing loudly if there is none. */
function first<T>(rows: T[]): T {
  const row = rows[0];
  if (row === undefined) throw new Error('Query returned no rows');
  return row;
}

describe('Health (e2e)', () => {
  let app: INestApplication;
  let migrator: DataSource;

  beforeAll(async () => {
    process.env['DATABASE_URL'] = url;
    process.env['MIGRATION_DATABASE_URL'] = url;
    process.env['NODE_ENV'] = 'test';

    migrator = new DataSource(buildDataSourceOptions(validateEnv(process.env), 'migration'));
    await migrator.initialize();
    await migrator.runMigrations();

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await migrator?.destroy();
  });

  it('GET /api/v1/health reports the database as up', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', checks: { database: 'up' } });
  });

  it('runs on PostgreSQL 18 with the baseline extensions and helpers', async () => {
    const { version } = first(
      await migrator.query<{ version: number }[]>(
        "SELECT current_setting('server_version_num')::int AS version",
      ),
    );
    expect(version).toBeGreaterThanOrEqual(180000);

    const extensions = await migrator.query<{ extname: string }[]>(
      'SELECT extname FROM pg_extension ORDER BY extname',
    );
    expect(extensions.map((e) => e.extname)).toEqual(
      expect.arrayContaining(['btree_gist', 'citext', 'pg_trgm', 'unaccent']),
    );

    const { folded } = first(
      await migrator.query<{ folded: string }[]>(
        "SELECT lower(immutable_unaccent('Kovács Árpád őrző')) AS folded",
      ),
    );
    expect(folded).toBe('kovacs arpad orzo');

    const { id } = first(await migrator.query<{ id: string }[]>('SELECT uuidv7() AS id'));
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-/);
  });

  it('serves nothing outside /api/v1', async () => {
    await request(app.getHttpServer()).get('/health').expect(404);
  });
});
