import request from 'supertest';
import { createUser, resetIdentity, signIn } from './support/identity.js';
import { createTestApp, first, type TestApp } from './support/test-app.js';

type Auth = { Authorization: string };
interface Estimate {
  id: string;
  status: string;
  revision: { id: string; version: number; netPrice: string; sections: { id: string }[] };
}

/** Phase 3d: estimate → quotation → acceptance → project budget and requirements (W2, W4, W8). */
describe('commercial chain (e2e)', () => {
  let t: TestApp;
  let owner: Auth;
  let m2: string;
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp({ THROTTLE_LIMIT: '1000' });
    m2 = first(await t.db.query<{ id: string }[]>(`SELECT id FROM units WHERE code = 'm2'`)).id;
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await resetIdentity(t.db);
    await createUser(t.db, { email: 'owner@pelda.hu', roles: ['owner'] });
    owner = { Authorization: `Bearer ${(await signIn(t.app, 'owner@pelda.hu')).token}` };
  });

  const post = async <T>(url: string, body: object, status = 201): Promise<T> =>
    (await http().post(url).set(owner).send(body).expect(status)).body.data as T;

  async function customer(): Promise<string> {
    return (
      await post<{ id: string }>('/api/v1/customers', {
        type: 'individual',
        name: 'Kiss Péter',
        contacts: [],
      })
    ).id;
  }

  /**
   * Two sections: Bontás (manual item: 3 m² × (1000.50 labor + 200 material) = 3601.50)
   * and Burkolás (10 m², 2 bags × 150 per m² = 3000.00); 10 % profit on direct cost.
   * Net price 7261.65.
   */
  async function finalizedEstimate(body: object): Promise<Estimate> {
    let e = await post<Estimate>('/api/v1/cost-estimates', { name: 'Fürdőszoba', ...body });
    const v = () => e.revision.version;
    e = await post(`/api/v1/cost-estimates/${e.id}/sections`, { name: 'Bontás', version: v() });
    e = await post(`/api/v1/cost-estimates/${e.id}/sections`, { name: 'Burkolás', version: v() });
    const [s1, s2] = e.revision.sections;
    e = await post(`/api/v1/cost-estimates/${e.id}/items`, {
      sectionId: s1!.id,
      name: 'Csempe bontása',
      unitId: m2,
      quantity: '3',
      pricingMode: 'manual',
      unitLaborCost: '1000.5',
      unitMaterialCost: '200',
      version: v(),
    });
    e = await post(`/api/v1/cost-estimates/${e.id}/items`, {
      sectionId: s2!.id,
      name: 'Padlóburkolás',
      unitId: m2,
      quantity: '10',
      materials: [{ name: 'Ragasztó zsák', unitCode: 'db', normQty: '2', unitPrice: '150' }],
      version: v(),
    });
    e = (
      await http()
        .put(`/api/v1/cost-estimates/${e.id}/additions`)
        .set(owner)
        .send({
          version: v(),
          additions: [{ kind: 'profit', method: 'percent', base: 'direct', percent: '10' }],
        })
        .expect(200)
    ).body.data;
    expect(e.revision.netPrice).toBe('7261.65');
    return post<Estimate>(`/api/v1/cost-estimates/${e.id}/finalize`, { version: v() });
  }

  async function sendAndAccept(quotationId: string, version: number, status = 200) {
    const sent = await post<{ revision: { version: number } }>(
      `/api/v1/quotations/${quotationId}/send`,
      { version },
      200,
    );
    return http()
      .post(`/api/v1/quotations/${quotationId}/decision`)
      .set(owner)
      .send({ version: sent.revision.version, decision: 'accepted' })
      .expect(status);
  }

  it('generates a quotation from a finalized estimate and sets up the project on acceptance', async () => {
    const customerId = await customer();
    const draft = await post<Estimate>('/api/v1/cost-estimates', { name: 'Vázlat', customerId });
    // Only a finalized estimate can become a quotation.
    await http()
      .post(`/api/v1/cost-estimates/${draft.id}/quotation`)
      .set(owner)
      .send({ detail: 'sections' })
      .expect(422);

    const e = await finalizedEstimate({ customerId });
    const q = await post<{
      id: string;
      project: unknown;
      revision: {
        version: number;
        netTotal: string;
        items: { description: string; unitCode: string; netAmount: string }[];
        sourceEstimate: { estimateId: string; netPrice: string };
      };
    }>(`/api/v1/cost-estimates/${e.id}/quotation`, { detail: 'sections' });
    expect(q.project).toBeNull();
    expect(q.revision.netTotal).toBe('7261.65');
    expect(q.revision.items.map((i) => [i.description, i.unitCode])).toEqual([
      ['Bontás', 'klt'],
      ['Burkolás', 'klt'],
    ]);
    expect(q.revision.sourceEstimate).toMatchObject({ estimateId: e.id, netPrice: '7261.65' });

    const byItem = await post<{ revision: { netTotal: string; items: unknown[] } }>(
      `/api/v1/cost-estimates/${e.id}/quotation`,
      { detail: 'items' },
    );
    expect(byItem.revision.items).toHaveLength(2);
    expect(byItem.revision.netTotal).toBe('7261.65');

    // Acceptance creates the project, moves it to "contracted", writes budget and requirements.
    const accepted = (await sendAndAccept(q.id, q.revision.version)).body.data as {
      project: { id: string };
    };
    const projectId = accepted.project.id;
    const project = (await http().get(`/api/v1/projects/${projectId}`).set(owner).expect(200)).body
      .data;
    expect(project.status.category).toBe('contracted');
    const phases = (
      await http().get(`/api/v1/projects/${projectId}/phases`).set(owner).expect(200)
    ).body.data.map((p: { name: string }) => p.name);
    expect(phases).toEqual(['Bontás', 'Burkolás']);

    let c = (await http().get(`/api/v1/projects/${projectId}/commercials`).set(owner).expect(200))
      .body.data;
    expect(c.contract).toMatchObject({ original: '7261.65', current: '7261.65' });
    expect(c.budget).toMatchObject({
      versionNo: 1,
      status: 'active',
      sourceType: 'cost_estimate',
      total: '6601.50',
    });
    expect(c.budget.byCategory).toMatchObject({ labor: '3001.50', material: '3600.00' });
    expect(c.requirements).toEqual([
      expect.objectContaining({
        name: 'Ragasztó zsák',
        unitCode: 'db',
        plannedQty: '20.0000',
        plannedTotal: '3000.00',
        phase: expect.objectContaining({ name: 'Burkolás' }),
      }),
    ]);

    // A second original quotation for the same project is refused.
    const again = await post<{ id: string; revision: { version: number } }>(
      `/api/v1/cost-estimates/${e.id}/quotation`,
      { detail: 'lump_sum', projectId },
    );
    await sendAndAccept(again.id, again.revision.version, 422);

    // W8: an accepted change order adds a budget version on top of the first.
    const extra = await finalizedEstimate({ customerId, projectId });
    const co = await post<{ id: string; kind: string; revision: { version: number } }>(
      `/api/v1/cost-estimates/${extra.id}/quotation`,
      { detail: 'lump_sum', kind: 'change_order', title: 'Pótmunka' },
    );
    expect(co.kind).toBe('change_order');
    await sendAndAccept(co.id, co.revision.version);
    c = (await http().get(`/api/v1/projects/${projectId}/commercials`).set(owner).expect(200)).body
      .data;
    expect(c.contract).toMatchObject({ changeOrders: '7261.65', current: '14523.30' });
    expect(c.budget).toMatchObject({ versionNo: 2, total: '13203.00' });
    expect(c.budgets.map((b: { status: string }) => b.status)).toEqual(['active', 'superseded']);
    expect(c.requirements).toHaveLength(2);

    // Old budget versions stay readable and their lines cannot be changed.
    const old = c.budgets[1].id;
    const v1 = (
      await http()
        .get(`/api/v1/projects/${projectId}/commercials?budgetId=${old}`)
        .set(owner)
        .expect(200)
    ).body.data;
    expect(v1.budget).toMatchObject({ versionNo: 1, total: '6601.50' });
    await expect(
      t.db.query(`UPDATE project_budget_lines SET amount_net = 0 WHERE budget_id = $1`, [old]),
    ).rejects.toThrow(/append-only/);
  });
});
