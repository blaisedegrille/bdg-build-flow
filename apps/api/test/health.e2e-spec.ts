import request from 'supertest';
import { type TestApp, createTestApp, first } from './support/test-app.js';

describe('Health and database baseline (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t?.close();
  });

  it('GET /api/v1/health reports the database as up', async () => {
    const res = await request(t.app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', checks: { database: 'up' } });
  });

  it('runs on PostgreSQL 18 with the baseline extensions and helpers', async () => {
    const { version } = first(
      await t.db.query<{ version: number }[]>(
        "SELECT current_setting('server_version_num')::int AS version",
      ),
    );
    expect(version).toBeGreaterThanOrEqual(180000);

    const extensions = await t.db.query<{ extname: string }[]>(
      'SELECT extname FROM pg_extension ORDER BY extname',
    );
    expect(extensions.map((e) => e.extname)).toEqual(
      expect.arrayContaining(['btree_gist', 'citext', 'pg_trgm', 'unaccent']),
    );

    const { folded } = first(
      await t.db.query<{ folded: string }[]>(
        "SELECT lower(immutable_unaccent('Kovács Árpád őrző')) AS folded",
      ),
    );
    expect(folded).toBe('kovacs arpad orzo');

    const { id } = first(await t.db.query<{ id: string }[]>('SELECT uuidv7() AS id'));
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-/);
  });
});
