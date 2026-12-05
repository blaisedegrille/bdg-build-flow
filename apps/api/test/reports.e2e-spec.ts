import request from 'supertest';
import { createUser, resetIdentity, signIn } from './support/identity.js';
import { createTestApp, type TestApp } from './support/test-app.js';

type Auth = { Authorization: string };

/** Phase 6c: every report runs against real data and exports. */
describe('reports (e2e)', () => {
  let t: TestApp;
  let owner: Auth;
  let worker: Auth;
  let projectId: string;
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp({ THROTTLE_LIMIT: '1000' });
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await resetIdentity(t.db);
    await createUser(t.db, { email: 'owner@pelda.hu', roles: ['owner'] });
    await createUser(t.db, { email: 'worker@pelda.hu', roles: ['worker'] });
    owner = { Authorization: `Bearer ${(await signIn(t.app, 'owner@pelda.hu')).token}` };
    worker = { Authorization: `Bearer ${(await signIn(t.app, 'worker@pelda.hu')).token}` };
    const customer = (
      await http()
        .post('/api/v1/customers')
        .set(owner)
        .send({ type: 'individual', name: 'Kiss Péter', contacts: [] })
        .expect(201)
    ).body.data;
    projectId = (
      await http()
        .post('/api/v1/projects')
        .set(owner)
        .send({ customerId: customer.id, name: 'Tetőcsere', plannedEnd: '2026-03-31' })
        .expect(201)
    ).body.data.id;
  });

  it('runs every available report and exports it', async () => {
    const list = (await http().get('/api/v1/reports').set(owner).expect(200)).body.data as {
      key: string;
      filters: string[];
    }[];
    expect(list.length).toBeGreaterThanOrEqual(11);
    for (const r of list) {
      const query = r.filters.includes('period') ? '?from=2026-01-01&to=2026-06-30' : '';
      const res = await http().get(`/api/v1/reports/${r.key}${query}`).set(owner).expect(200);
      expect(res.body.data.info.key).toBe(r.key);
    }

    const profitability = (
      await http()
        .get(`/api/v1/reports/project-profitability?projectId=${projectId}`)
        .set(owner)
        .expect(200)
    ).body.data;
    expect(profitability.rows).toMatchObject([
      { name: 'Tetőcsere', actual_cost: '0', invoiced_net: '0', profit: '0.00', margin: null },
    ]);

    const months = (
      await http()
        .get('/api/v1/reports/monthly-finance?from=2026-01-15&to=2026-03-10')
        .set(owner)
        .expect(200)
    ).body.data;
    expect(months.rows.map((r: { month: string }) => r.month)).toEqual([
      '2026-01',
      '2026-02',
      '2026-03',
    ]);
    expect(months.totals.received).toBe('0.00');

    const xlsx = await http()
      .get('/api/v1/reports/project-schedule/export?from=2026-01-01&to=2026-06-30')
      .set(owner)
      .buffer(true)
      .expect(200);
    expect(xlsx.headers['content-disposition']).toContain(
      'project-schedule_2026-01-01_2026-06-30.xlsx',
    );
    const csv = await http()
      .get('/api/v1/reports/project-schedule/export?format=csv&from=2026-01-01&to=2026-06-30')
      .set(owner)
      .expect(200);
    expect(csv.text).toContain('Tetőcsere');
  });

  it('validates the period and guards access', async () => {
    await http()
      .get('/api/v1/reports/monthly-finance?from=2026-05-01&to=2026-04-01')
      .set(owner)
      .expect(400);
    await http().get('/api/v1/reports/no-such-report').set(owner).expect(404);
    // Workers have no reports.read.
    await http().get('/api/v1/reports').set(worker).expect(403);
  });
});
