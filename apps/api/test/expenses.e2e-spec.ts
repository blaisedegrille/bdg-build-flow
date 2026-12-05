import request from 'supertest';
import { createUser, resetIdentity, signIn } from './support/identity.js';
import { createTestApp, first, type TestApp } from './support/test-app.js';

type Auth = { Authorization: string };
interface Expense {
  id: string;
  expenseNo: string;
  status: string;
  version: number;
  totalNet: string;
  totalVat: string;
  totalGross: string;
  lines: { net: string; vat: string; gross: string; unitCode: string; movementId: string | null }[];
}

/** Phase 5b: expenses posting to projects, warehouses and overhead; voiding (W7). */
describe('expenses (e2e)', () => {
  let t: TestApp;
  let owner: Auth;
  let worker: Auth;
  let kg: string;
  let vat27: string;
  let central: string;
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp({ THROTTLE_LIMIT: '1000' });
    kg = first(await t.db.query<{ id: string }[]>(`SELECT id FROM units WHERE code = 'kg'`)).id;
    vat27 = first(
      await t.db.query<{ id: string }[]>(
        `SELECT id FROM vat_rates WHERE rate_percent = 27 AND is_active ORDER BY code LIMIT 1`,
      ),
    ).id;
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

  async function setup() {
    const glue = await post<{ id: string }>('/api/v1/materials', {
      sku: 'RAG',
      name: 'Ragasztó',
      unitId: kg,
    });
    const supplier = await post<{ id: string }>('/api/v1/suppliers', { name: 'Tüzép Kft.' });
    const customer = await post<{ id: string }>('/api/v1/customers', {
      type: 'individual',
      name: 'Kiss Péter',
      contacts: [],
    });
    const project = await post<{ id: string }>('/api/v1/projects', {
      customerId: customer.id,
      name: 'Fürdőszoba',
    });
    return { glue: glue.id, supplier: supplier.id, project: project.id };
  }

  it('posts project, warehouse and overhead lines, guards duplicates and voids', async () => {
    const { glue, supplier, project } = await setup();
    const body = {
      supplierId: supplier,
      documentNumber: 'TZ-2026/0042',
      documentDate: '2026-11-20',
      dueDate: '2026-12-05',
      lines: [
        {
          description: 'Csemperagasztó a helyszínre',
          quantity: '3',
          unitCode: 'zsák',
          unitPriceNet: '4990',
          vatRateId: vat27,
          allocation: 'project',
          projectId: project,
        },
        {
          description: 'Ragasztó raktárra',
          materialId: glue,
          quantity: '100',
          unitCode: 'x',
          unitPriceNet: '238',
          vatRateId: vat27,
          allocation: 'warehouse',
          warehouseId: central,
        },
        {
          description: 'Szállítási díj',
          quantity: '1',
          unitCode: 'db',
          unitPriceNet: '5000',
          vatRateId: vat27,
          allocation: 'overhead',
        },
      ],
    };
    // Workers may not record expenses.
    await post('/api/v1/expenses', body, 403, worker);
    const draft = await post<Expense>('/api/v1/expenses', body);
    expect(draft).toMatchObject({
      status: 'draft',
      totalNet: '43770.00',
      totalVat: '11817.90',
      totalGross: '55587.90',
    });
    expect(draft.expenseNo).toMatch(/^KI-\d{4}-0001$/);
    // A warehouse line takes the material's unit.
    expect(draft.lines[1]!.unitCode).toBe('kg');
    // The same supplier document twice is refused (case-insensitively).
    await post('/api/v1/expenses', { ...body, documentNumber: 'tz-2026/0042' }, 409);

    const posted = await post<Expense>(`/api/v1/expenses/${draft.id}/post`, {
      version: draft.version,
    });
    expect(posted.status).toBe('posted');
    expect(posted.lines[1]!.movementId).toBeTruthy();
    const costs = (
      await http().get(`/api/v1/projects/${project}/cost-entries`).set(owner).expect(200)
    ).body.data as { amountNet: string; sourceType: string; category: string }[];
    expect(costs).toEqual([
      expect.objectContaining({
        amountNet: '14970.00',
        sourceType: 'expense_line',
        category: 'material',
      }),
    ]);
    const stock = (
      await http()
        .get(`/api/v1/inventory/stock?materialId=${glue}&warehouseId=${central}`)
        .set(owner)
        .expect(200)
    ).body.data[0];
    expect(stock).toMatchObject({ qtyOnHand: '100.0000', stockValue: '23800.00' });

    // Posted expenses are not edited; voiding reverses the cost and the receipt.
    await http()
      .put(`/api/v1/expenses/${draft.id}`)
      .set(owner)
      .send({ ...body, version: posted.version })
      .expect(422);
    const voided = await post<Expense>(`/api/v1/expenses/${draft.id}/void`, {
      reason: 'Hibás számla',
      version: posted.version,
    });
    expect(voided.status).toBe('voided');
    const after = (
      await http().get(`/api/v1/projects/${project}/cost-entries`).set(owner).expect(200)
    ).body.data as { amountNet: string }[];
    expect(after.map((c) => c.amountNet).sort()).toEqual(['-14970.00', '14970.00']);
    const emptied = (
      await http()
        .get(`/api/v1/inventory/stock?materialId=${glue}&warehouseId=${central}`)
        .set(owner)
        .expect(200)
    ).body.data[0];
    expect(emptied).toMatchObject({ qtyOnHand: '0.0000', stockValue: '0.00' });
    // Once voided, the document can be entered again.
    await post('/api/v1/expenses', body);
  });

  it('refuses to void when the delivered stock was already used', async () => {
    const { glue, project } = await setup();
    const expense = await post<Expense>('/api/v1/expenses', {
      vendorName: 'Barkácsáruház',
      documentDate: '2026-11-20',
      lines: [
        {
          description: 'Ragasztó',
          materialId: glue,
          quantity: '10',
          unitCode: 'kg',
          unitPriceNet: '250',
          vatRateId: vat27,
          allocation: 'warehouse',
          warehouseId: central,
        },
      ],
      post: true,
    });
    expect(expense.status).toBe('posted');
    await post('/api/v1/inventory/issues', {
      warehouseId: central,
      projectId: project,
      lines: [{ materialId: glue, quantity: '4' }],
    });
    await post(
      `/api/v1/expenses/${expense.id}/void`,
      { reason: 'Teszt', version: expense.version },
      422,
    );
    // Seller is required without a supplier record.
    await post(
      '/api/v1/expenses',
      {
        documentDate: '2026-11-20',
        lines: [
          {
            description: 'x',
            quantity: '1',
            unitCode: 'db',
            unitPriceNet: '1',
            vatRateId: vat27,
            allocation: 'overhead',
          },
        ],
      },
      400,
    );
  });
});
