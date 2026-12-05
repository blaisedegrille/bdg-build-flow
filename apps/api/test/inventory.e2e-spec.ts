import request from 'supertest';
import { createUser, resetIdentity, signIn } from './support/identity.js';
import { createTestApp, first, type TestApp } from './support/test-app.js';

type Auth = { Authorization: string };
interface Movement {
  id: string;
  movementNo: string;
  type: string;
  qtyDelta: string;
  qtyAfter: string;
  unitCost: string | null;
  totalCost: string | null;
}

/** Phase 4a: warehouses, weighted average stock, project issues, reservations, cost ledger. */
describe('inventory (e2e)', () => {
  let t: TestApp;
  let owner: Auth;
  let worker: Auth;
  let kg: string;
  let central: string;
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp({ THROTTLE_LIMIT: '1000' });
    kg = first(await t.db.query<{ id: string }[]>(`SELECT id FROM units WHERE code = 'kg'`)).id;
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
    central = first(
      await t.db.query<{ id: string }[]>(`SELECT id FROM warehouses WHERE code = 'KOZPONTI'`),
    ).id;
  });

  const post = async <T>(url: string, body: object, status = 201, auth = owner): Promise<T> =>
    (await http().post(url).set(auth).send(body).expect(status)).body.data as T;

  async function setup(): Promise<{ glue: string; project: string }> {
    const glue = await post<{ id: string }>('/api/v1/materials', {
      sku: 'RAG',
      name: 'Ragasztó',
      unitId: kg,
    });
    const customer = await post<{ id: string }>('/api/v1/customers', {
      type: 'individual',
      name: 'Kiss Péter',
      contacts: [],
    });
    const project = await post<{ id: string }>('/api/v1/projects', {
      customerId: customer.id,
      name: 'Fürdőszoba',
    });
    return { glue: glue.id, project: project.id };
  }

  const stockOf = async (materialId: string, warehouseId = central) =>
    first(
      (
        await http()
          .get(`/api/v1/inventory/stock?materialId=${materialId}&warehouseId=${warehouseId}`)
          .set(owner)
          .expect(200)
      ).body.data as {
        qtyOnHand: string;
        qtyReserved: string;
        qtyAvailable: string;
        avgUnitCost: string;
        stockValue: string;
      }[],
    );

  it('values stock at weighted average cost and posts project issues and returns to the ledger', async () => {
    const { glue, project } = await setup();
    const r1 = await post<{ movements: Movement[] }>('/api/v1/inventory/receipts', {
      warehouseId: central,
      documentRef: 'SZ-123',
      lines: [{ materialId: glue, quantity: '100', unitCost: '238' }],
    });
    expect(r1.movements[0]).toMatchObject({ type: 'receipt', qtyAfter: '100.0000' });
    expect(r1.movements[0]!.movementNo).toMatch(/^RM-\d{4}-0001$/);
    await post('/api/v1/inventory/receipts', {
      warehouseId: central,
      lines: [{ materialId: glue, quantity: '50', unitCost: '229' }],
    });
    expect(await stockOf(glue)).toMatchObject({
      qtyOnHand: '150.0000',
      avgUnitCost: '235.0000',
      stockValue: '35250.00',
    });
    // The receipt became the catalogue purchase price.
    const material = (await http().get(`/api/v1/materials/${glue}`).set(owner).expect(200)).body
      .data;
    expect(material.currentPurchasePrice).toBe('229.0000');

    // Issue 30 kg to the project: 30 × 235 = 7050.00 material cost.
    const issue = await post<{ movements: Movement[] }>('/api/v1/inventory/issues', {
      warehouseId: central,
      projectId: project,
      lines: [{ materialId: glue, quantity: '30' }],
    });
    expect(issue.movements[0]).toMatchObject({
      type: 'issue_to_project',
      qtyDelta: '-30.0000',
      totalCost: '7050.00',
    });
    // More than is on hand is refused.
    await post(
      '/api/v1/inventory/issues',
      { warehouseId: central, projectId: project, lines: [{ materialId: glue, quantity: '500' }] },
      422,
    );

    // Return 10 kg at the project's own issue cost: −2350.00.
    await post('/api/v1/inventory/returns', {
      warehouseId: central,
      projectId: project,
      lines: [{ materialId: glue, quantity: '10' }],
    });
    await post(
      '/api/v1/inventory/returns',
      { warehouseId: central, projectId: project, lines: [{ materialId: glue, quantity: '25' }] },
      422,
    );
    const costs = (
      await http().get(`/api/v1/projects/${project}/cost-entries`).set(owner).expect(200)
    ).body.data as { amountNet: string; sourceType: string }[];
    expect(costs.map((c) => c.amountNet).sort()).toEqual(['-2350.00', '7050.00']);
    const c = (await http().get(`/api/v1/projects/${project}/commercials`).set(owner).expect(200))
      .body.data;
    expect(c.actual).toMatchObject({ total: '4700.00', byCategory: { material: '4700.00' } });
    expect(await stockOf(glue)).toMatchObject({ qtyOnHand: '130.0000', stockValue: '30550.00' });

    // The ledgers cannot be edited.
    await expect(t.db.query(`UPDATE inventory_movements SET notes = 'x'`)).rejects.toThrow(
      /append-only/,
    );
    await expect(t.db.query(`DELETE FROM project_cost_entries`)).rejects.toThrow(/append-only/);

    // Workers see quantities but not values.
    const seen = (
      await http().get(`/api/v1/inventory/stock?materialId=${glue}`).set(worker).expect(200)
    ).body.data[0];
    expect(seen).toMatchObject({ qtyOnHand: '130.0000', avgUnitCost: null, stockValue: null });
    await post(
      '/api/v1/inventory/adjustments',
      {
        warehouseId: central,
        type: 'waste',
        reasonCode: 'damaged',
        notes: 'Átázott',
        lines: [{ materialId: glue, quantity: '1' }],
      },
      403,
      worker,
    );
  });

  it('reserves stock for a project and fulfils the reservation on issue', async () => {
    const { glue, project } = await setup();
    await post('/api/v1/inventory/adjustments', {
      warehouseId: central,
      type: 'opening',
      reasonCode: 'stocktake',
      notes: 'Nyitókészlet',
      lines: [{ materialId: glue, quantity: '20', unitCost: '200' }],
    });
    const res = await post<{ id: string; version: number; status: string }>(
      '/api/v1/inventory/reservations',
      { projectId: project, materialId: glue, warehouseId: central, quantity: '15' },
    );
    expect(await stockOf(glue)).toMatchObject({ qtyReserved: '15.0000', qtyAvailable: '5.0000' });
    // Reserved stock is not free for others (another warehouse transfer, waste…).
    await post(
      '/api/v1/inventory/adjustments',
      {
        warehouseId: central,
        type: 'waste',
        reasonCode: 'damaged',
        notes: 'Sérült',
        lines: [{ materialId: glue, quantity: '6' }],
      },
      422,
    );
    // Issuing to the project uses its reservation.
    await post('/api/v1/inventory/issues', {
      warehouseId: central,
      projectId: project,
      lines: [{ materialId: glue, quantity: '10' }],
    });
    expect(await stockOf(glue)).toMatchObject({
      qtyOnHand: '10.0000',
      qtyReserved: '5.0000',
      qtyAvailable: '5.0000',
    });
    const list = (
      await http().get(`/api/v1/inventory/reservations?projectId=${project}`).set(owner).expect(200)
    ).body.data;
    expect(list[0]).toMatchObject({ status: 'active', qtyFulfilled: '10.0000' });
    const released = await post<{ status: string }>(
      `/api/v1/inventory/reservations/${res.id}/release`,
      { version: list[0].version },
    );
    expect(released.status).toBe('released');
    expect(await stockOf(glue)).toMatchObject({ qtyReserved: '0.0000', qtyAvailable: '10.0000' });
  });

  it('transfers between warehouses at value and keeps used warehouses', async () => {
    const { glue } = await setup();
    const site = await post<{ id: string; version: number }>('/api/v1/warehouses', {
      code: 'kont1',
      name: 'Konténer 1',
    });
    await post('/api/v1/inventory/receipts', {
      warehouseId: central,
      lines: [{ materialId: glue, quantity: '3', unitCost: '33.3333' }],
    });
    const t1 = await post<{ movements: Movement[] }>('/api/v1/inventory/transfers', {
      fromWarehouseId: central,
      toWarehouseId: site.id,
      lines: [{ materialId: glue, quantity: '1' }],
    });
    expect(t1.movements.map((m) => [m.type, m.totalCost])).toEqual([
      ['transfer_out', '33.33'],
      ['transfer_in', '33.33'],
    ]);
    expect(await stockOf(glue, site.id)).toMatchObject({
      qtyOnHand: '1.0000',
      stockValue: '33.33',
    });
    await http().delete(`/api/v1/warehouses/${site.id}`).set(owner).expect(422);
    // A warehouse with stock cannot be closed.
    await http()
      .patch(`/api/v1/warehouses/${site.id}`)
      .set(owner)
      .send({ version: site.version, isActive: false })
      .expect(422);
  });

  it('records manual cost corrections and reverses them once', async () => {
    const { project } = await setup();
    const entry = await post<{ id: string }>(`/api/v1/projects/${project}/cost-entries`, {
      costDate: '2026-12-01',
      category: 'subcontract',
      amountNet: '125000',
      description: 'Villanyszerelés alvállalkozó',
    });
    const reversal = await post<{ amountNet: string; reversalOfId: string }>(
      `/api/v1/projects/${project}/cost-entries/${entry.id}/reverse`,
      { reason: 'Rossz projekt' },
    );
    expect(reversal).toMatchObject({ amountNet: '-125000.00', reversalOfId: entry.id });
    await post(
      `/api/v1/projects/${project}/cost-entries/${entry.id}/reverse`,
      { reason: 'Megint' },
      422,
    );
  });
});
