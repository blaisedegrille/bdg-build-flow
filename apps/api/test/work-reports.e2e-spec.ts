import request from 'supertest';
import { createUser, resetIdentity, signIn } from './support/identity.js';
import { createTestApp, type TestApp } from './support/test-app.js';

type Auth = { Authorization: string };
interface Report {
  id: string;
  reportNo: string;
  status: string;
  version: number;
  totalHours: string;
  postedCost: string | null;
  editable: boolean;
  entries: { hours: string; hourlyCost: string | null; laborCost: string | null }[];
  equipment: { cost: string | null }[];
}
interface Entry {
  category: string;
  amountNet: string;
  sourceType: string;
  reversalOfId: string | null;
}

/** Phase 5a: work reports, approval posting labour and equipment cost (W6). */
describe('work reports (e2e)', () => {
  let t: TestApp;
  let owner: Auth;
  let worker: Auth;
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp({ THROTTLE_LIMIT: '1000' });
  });
  afterAll(async () => {
    await t?.close();
  });

  const post = async <T>(url: string, body: object, status = 201, auth = owner): Promise<T> =>
    (await http().post(url).set(auth).send(body).expect(status)).body.data as T;
  const costs = async (projectId: string): Promise<Entry[]> =>
    (await http().get(`/api/v1/projects/${projectId}/cost-entries`).set(owner).expect(200)).body
      .data as Entry[];

  async function setup() {
    await resetIdentity(t.db);
    await createUser(t.db, { email: 'owner@pelda.hu', roles: ['owner'] });
    const workerId = await createUser(t.db, { email: 'worker@pelda.hu', roles: ['worker'] });
    owner = { Authorization: `Bearer ${(await signIn(t.app, 'owner@pelda.hu')).token}` };
    const customer = await post<{ id: string }>('/api/v1/customers', {
      type: 'individual',
      name: 'Kiss Péter',
      contacts: [],
    });
    const project = await post<{ id: string; version: number }>('/api/v1/projects', {
      customerId: customer.id,
      name: 'Fürdőszoba',
    });
    const bela = await post<{ id: string }>('/api/v1/employees', { fullName: 'Kovács Béla' });
    const anna = await post<{ id: string }>('/api/v1/employees', { fullName: 'Nagy Anna' });
    await t.db.query('UPDATE users SET employee_id = $1 WHERE id = $2', [bela.id, workerId]);
    await t.db.query('INSERT INTO project_members (project_id, employee_id) VALUES ($1, $2)', [
      project.id,
      bela.id,
    ]);
    worker = { Authorization: `Bearer ${(await signIn(t.app, 'worker@pelda.hu')).token}` };
    const drill = await post<{ id: string }>('/api/v1/equipment', {
      internalCode: 'GEP-001',
      name: 'Ütvefúró',
      internalHourlyRate: '500',
    });
    return { project, bela, anna, drill };
  }

  it('prices approved hours at the rate on the report date, and reverses on reopen', async () => {
    const { project, bela, drill } = await setup();
    await post(`/api/v1/employees/${bela.id}/cost-rates`, {
      hourlyCost: '3000',
      validFrom: '2026-01-01',
    });
    const rates = await post<{ validTo: string | null }[]>(
      `/api/v1/employees/${bela.id}/cost-rates`,
      { hourlyCost: '3500', validFrom: '2026-06-01' },
    );
    expect(rates.map((r) => r.validTo)).toEqual([null, '2026-06-01']);
    await post(
      `/api/v1/employees/${bela.id}/cost-rates`,
      { hourlyCost: '1', validFrom: '2026-03-01' },
      422,
    );

    // A worker records their own day and submits it; the hours come from the times.
    const draft = await post<Report>(
      '/api/v1/work-reports',
      {
        projectId: project.id,
        reportDate: '2026-05-20',
        entries: [{ employeeId: bela.id, startTime: '07:00', endTime: '15:30', breakMinutes: 30 }],
        equipment: [{ equipmentId: drill.id, usageHours: '2' }],
        materials: [{ description: 'Csemperagasztó', quantity: '3', unitCode: 'zsák' }],
        clientRef: '0191a6f0-0000-7000-8000-000000000001',
      },
      201,
      worker,
    );
    expect(draft).toMatchObject({ status: 'draft', totalHours: '8.00', editable: true });
    expect(draft.entries[0]!.hourlyCost).toBeNull();
    // The same offline submission again returns the same report.
    const again = await post<Report>(
      '/api/v1/work-reports',
      {
        projectId: project.id,
        reportDate: '2026-05-20',
        entries: [{ employeeId: bela.id, hours: '1' }],
        clientRef: '0191a6f0-0000-7000-8000-000000000001',
      },
      201,
      worker,
    );
    expect(again.id).toBe(draft.id);

    const submitted = await post<Report>(
      `/api/v1/work-reports/${draft.id}/submit`,
      { version: draft.version },
      201,
      worker,
    );
    expect(submitted.status).toBe('submitted');
    // Locked once submitted; workers cannot approve.
    await http()
      .put(`/api/v1/work-reports/${draft.id}`)
      .set(worker)
      .send({
        projectId: project.id,
        reportDate: '2026-05-20',
        entries: [],
        version: submitted.version,
      })
      .expect(422);
    await post(
      `/api/v1/work-reports/${draft.id}/approve`,
      { version: submitted.version },
      403,
      worker,
    );

    const approved = await post<Report>(`/api/v1/work-reports/${draft.id}/approve`, {
      version: submitted.version,
    });
    expect(approved).toMatchObject({ status: 'approved', postedCost: '25000.00' });
    expect(approved.entries[0]).toMatchObject({ hourlyCost: '3000.0000', laborCost: '24000.00' });
    expect(approved.equipment[0]!.cost).toBe('1000.00');
    let ledger = await costs(project.id);
    expect(ledger.map((e) => [e.category, e.amountNet]).sort()).toEqual([
      ['equipment', '1000.00'],
      ['labor', '24000.00'],
    ]);

    // Undoing the approval reverses; approving again posts afresh.
    const reopened = await post<Report>(`/api/v1/work-reports/${draft.id}/reopen`, {
      reason: 'Rossz óraszám',
      version: approved.version,
    });
    expect(reopened.status).toBe('submitted');
    ledger = await costs(project.id);
    expect(ledger.filter((e) => e.reversalOfId)).toHaveLength(2);
    const reapproved = await post<Report>(`/api/v1/work-reports/${draft.id}/approve`, {
      version: reopened.version,
    });
    expect(reapproved.status).toBe('approved');
    ledger = await costs(project.id);
    expect(ledger).toHaveLength(6);
    const total = ledger.reduce((s, e) => s + Number(e.amountNet), 0);
    expect(total).toBe(25000);
  });

  it('refuses approval without a cost rate, and enforces own-scope rules', async () => {
    const { project, bela, anna } = await setup();
    // A worker cannot report someone else's hours.
    await post(
      '/api/v1/work-reports',
      {
        projectId: project.id,
        reportDate: '2026-05-20',
        entries: [{ employeeId: anna.id, hours: '8' }],
      },
      400,
      worker,
    );
    const report = await post<Report>('/api/v1/work-reports', {
      projectId: project.id,
      reportDate: '2026-05-20',
      entries: [
        { employeeId: bela.id, hours: '8' },
        { employeeId: anna.id, hours: '4' },
      ],
      submit: true,
    });
    expect(report.status).toBe('submitted');
    await post(`/api/v1/work-reports/${report.id}/approve`, { version: report.version }, 422);

    const rejected = await post<Report>(`/api/v1/work-reports/${report.id}/reject`, {
      reason: 'Hiányzik a leírás',
      version: report.version,
    });
    expect(rejected).toMatchObject({ status: 'rejected', editable: true });
    // The worker is on the report, so they see it; only a draft can be deleted.
    await http().get(`/api/v1/work-reports/${report.id}`).set(worker).expect(200);
    const workerList = (await http().get('/api/v1/work-reports').set(worker).expect(200)).body;
    expect(workerList.meta.total).toBe(1);
    await http().delete(`/api/v1/work-reports/${report.id}`).set(owner).expect(422);
  });
});
