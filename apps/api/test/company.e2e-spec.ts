import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PROBLEM_TYPES } from '@buildflow/contracts';
import request from 'supertest';
import { NumberingService } from '../src/modules/numbering/numbering.service.js';
import { createUser, resetIdentity, signIn } from './support/identity.js';
import { createTestApp, first, type TestApp } from './support/test-app.js';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describe('company, reference data, numbering and activity log (e2e)', () => {
  let t: TestApp;
  let owner: { Authorization: string };
  let viewer: { Authorization: string };
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp({
      THROTTLE_LIMIT: '1000',
      STORAGE_DIR: mkdtempSync(join(tmpdir(), 'buildflow-storage-')),
    });
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await resetIdentity(t.db);
    await t.db.query(
      "UPDATE company_profile SET legal_name = 'Saját cég', short_name = NULL, logo_file_id = NULL, primary_color = '#005cbb'",
    );
    await createUser(t.db, { email: 'owner@pelda.hu', roles: ['owner'] });
    await createUser(t.db, { email: 'viewer@pelda.hu', roles: ['viewer'] });
    owner = { Authorization: `Bearer ${(await signIn(t.app, 'owner@pelda.hu')).token}` };
    viewer = { Authorization: `Bearer ${(await signIn(t.app, 'viewer@pelda.hu')).token}` };
  });

  it('serves public branding without sign-in', async () => {
    const res = await http().get('/api/v1/company/branding').expect(200);
    expect(res.body.data).toMatchObject({
      name: 'Saját cég',
      primaryColor: '#005cbb',
      logoUrl: null,
    });
  });

  it('updates the company profile with optimistic locking and logs the change', async () => {
    const { body } = await http().get('/api/v1/company').set(owner).expect(200);
    const updated = await http()
      .patch('/api/v1/company')
      .set(owner)
      .send({
        version: body.data.version,
        legalName: 'Példa Építő Kft.',
        shortName: 'Példa Építő',
        address: { postalCode: '1011', city: 'Budapest', street: 'Fő utca 1.', country: 'HU' },
      })
      .expect(200);
    expect(updated.body.data).toMatchObject({
      legalName: 'Példa Építő Kft.',
      address: { city: 'Budapest' },
    });
    await http()
      .patch('/api/v1/company')
      .set(owner)
      .send({ version: body.data.version, shortName: 'X' })
      .expect(409);
    expect((await http().get('/api/v1/company/branding')).body.data.name).toBe('Példa Építő');

    const log = await http().get('/api/v1/activity-log?entityType=company').set(owner).expect(200);
    expect(log.body.data[0]).toMatchObject({ action: 'company.updated' });
    expect(log.body.data[0].changes.legalName).toEqual({
      from: 'Saját cég',
      to: 'Példa Építő Kft.',
    });
  });

  it('rejects unreadable brand colours and non-admins', async () => {
    const { body } = await http().get('/api/v1/company').set(owner).expect(200);
    const res = await http()
      .patch('/api/v1/company')
      .set(owner)
      .send({ version: body.data.version, primaryColor: '#808080' })
      .expect(400);
    expect(res.body.errors[0]).toMatchObject({ field: 'primaryColor', code: 'lowContrast' });
    await http()
      .patch('/api/v1/company')
      .set(viewer)
      .send({ version: body.data.version })
      .expect(403);
  });

  it('accepts real images as logo and serves them publicly', async () => {
    await http()
      .put('/api/v1/company/logo')
      .set(owner)
      .attach('file', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'logo.png')
      .expect(400);
    const res = await http()
      .put('/api/v1/company/logo')
      .set(owner)
      .attach('file', PNG, 'logo.png')
      .expect(200);
    expect(res.body.data.hasLogo).toBe(true);
    const branding = (await http().get('/api/v1/company/branding')).body.data;
    const logo = await http().get(branding.logoUrl).expect(200);
    expect(logo.headers['content-type']).toBe('image/png');
    expect(Buffer.compare(logo.body as Buffer, PNG)).toBe(0);
    await http().delete('/api/v1/company/logo').set(owner).expect(200);
    await http().get('/api/v1/company/logo').expect(404);
  });

  it('lists and edits reference data', async () => {
    const code = `t${Date.now().toString(36)}`;
    const vat = await http().get('/api/v1/vat-rates').set(viewer).expect(200);
    const codes = vat.body.data.map((v: { code: string }) => v.code);
    expect(codes).toEqual(expect.arrayContaining(['27', '5', 'AAM', 'FAD']));
    expect(vat.body.data.find((v: { code: string }) => v.code === '27').ratePercent).toBe(
      '27.0000',
    );

    await http()
      .post('/api/v1/vat-rates')
      .set(owner)
      .send({ code: 'FAD2', label: 'x', ratePercent: '5', kind: 'reverse_charge' })
      .expect(400);
    await http().post('/api/v1/units').set(viewer).send({}).expect(403);
    const unit = await http()
      .post('/api/v1/units')
      .set(owner)
      .send({
        code,
        name: 'raklap',
        symbol: 'rkl',
        dimension: 'count',
        allowsDecimal: false,
      })
      .expect(201);
    await http()
      .post('/api/v1/units')
      .set(owner)
      .send({
        code,
        name: 'raklap',
        symbol: 'rkl',
        dimension: 'count',
        allowsDecimal: false,
      })
      .expect(409);
    await http()
      .patch(`/api/v1/units/${unit.body.data.id}`)
      .set(owner)
      .send({ version: 1, isActive: false })
      .expect(200);
    const active = await http().get('/api/v1/units').set(viewer).expect(200);
    expect(active.body.data.map((u: { code: string }) => u.code)).not.toContain(code);
    const everything = await http().get('/api/v1/units?include=all').set(viewer).expect(200);
    expect(everything.body.data.map((u: { code: string }) => u.code)).toContain(code);
  });

  it('keeps one active status per category and protects the default VAT rate', async () => {
    const statuses = (await http().get('/api/v1/project-statuses').set(owner).expect(200)).body
      .data;
    const lead = statuses.find((s: { category: string }) => s.category === 'lead');
    const res = await http()
      .patch(`/api/v1/project-statuses/${lead.id}`)
      .set(owner)
      .send({ version: lead.version, isActive: false })
      .expect(422);
    expect(res.body.type).toBe(PROBLEM_TYPES.businessRule);

    const company = (await http().get('/api/v1/company').set(owner)).body.data;
    const defaultRate = (await http().get('/api/v1/vat-rates').set(owner)).body.data.find(
      (v: { id: string }) => v.id === company.defaultVatRateId,
    );
    await http()
      .patch(`/api/v1/vat-rates/${defaultRate.id}`)
      .set(owner)
      .send({ version: defaultRate.version, isActive: false })
      .expect(422);
  });

  it('numbers documents per year without duplicates under concurrency', async () => {
    const numbering = t.app.get(NumberingService);
    const date = new Date('2026-05-01');
    const results = await Promise.all(
      Array.from({ length: 20 }, () => numbering.next({ key: 'test', prefix: 'T' }, date)),
    );
    expect(new Set(results).size).toBe(20);
    expect([...results].sort()[0]).toBe('T-2026-0001');
    expect(await numbering.next({ key: 'test', prefix: 'T' }, new Date('2027-01-02'))).toBe(
      'T-2027-0001',
    );
  });

  it('keeps the activity log append-only for the application role', async () => {
    const grants = await t.db.query<{ privilege_type: string }[]>(
      `SELECT privilege_type FROM information_schema.role_table_grants
        WHERE table_name = 'activity_logs' AND grantee = 'buildflow_app'`,
    );
    const privileges = grants.map((g) => g.privilege_type);
    if (privileges.length > 0) {
      expect(privileges).toEqual(expect.arrayContaining(['INSERT', 'SELECT']));
      expect(privileges).not.toContain('UPDATE');
      expect(privileges).not.toContain('DELETE');
    }
    const { count } = first(
      await t.db.query<{ count: string }[]>('SELECT count(*) FROM activity_logs'),
    );
    expect(Number(count)).toBeGreaterThan(0);
  });
});
