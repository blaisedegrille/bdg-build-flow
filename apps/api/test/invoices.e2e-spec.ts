import request from 'supertest';
import { createUser, resetIdentity, signIn } from './support/identity.js';
import { createTestApp, first, type TestApp } from './support/test-app.js';

type Auth = { Authorization: string };
interface Invoice {
  id: string;
  version: number;
  net: string;
  vat: string;
  gross: string;
  paid: string;
  outstanding: string;
  status: string;
  paymentStatus: string;
  payments: { id: string; amount: string; reversed: boolean }[];
}

/** Phase 5c: invoices, payments and the project's income and profitability (W9, W10). */
describe('invoices and payments (e2e)', () => {
  let t: TestApp;
  let owner: Auth;
  let vat27: string;
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp({ THROTTLE_LIMIT: '1000' });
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
    owner = { Authorization: `Bearer ${(await signIn(t.app, 'owner@pelda.hu')).token}` };
  });

  const post = async <T>(url: string, body: object, status = 201): Promise<T> =>
    (await http().post(url).set(owner).send(body).expect(status)).body.data as T;

  async function project(): Promise<string> {
    const customer = await post<{ id: string }>('/api/v1/customers', {
      type: 'individual',
      name: 'Kiss Péter',
      contacts: [],
    });
    return (
      await post<{ id: string }>('/api/v1/projects', { customerId: customer.id, name: 'Tetőcsere' })
    ).id;
  }

  it('records an invoice, matches payments and reverses them', async () => {
    const projectId = await project();
    const body = {
      invoiceNumber: 'E-2026-17',
      projectId,
      kind: 'advance',
      issueDate: '2026-11-02',
      dueDate: '2026-11-10',
      net: '1000000',
      vatRateId: vat27,
    };
    const invoice = await post<Invoice>('/api/v1/invoices', body);
    expect(invoice).toMatchObject({
      net: '1000000.00',
      vat: '270000.00',
      gross: '1270000.00',
      outstanding: '1270000.00',
      paymentStatus: 'unpaid',
    });
    await post('/api/v1/invoices', { ...body, invoiceNumber: 'e-2026-17' }, 409);

    // Overpayment is refused; a partial payment leaves the rest outstanding.
    await post(
      `/api/v1/invoices/${invoice.id}/payments`,
      { amount: '1270000.01', paidOn: '2026-11-08', method: 'transfer' },
      400,
    );
    const partly = await post<Invoice>(`/api/v1/invoices/${invoice.id}/payments`, {
      amount: '1000000',
      paidOn: '2026-11-08',
      method: 'transfer',
      reference: 'K&H 123',
    });
    expect(partly).toMatchObject({
      paid: '1000000.00',
      outstanding: '270000.00',
      paymentStatus: 'partial',
    });

    // An invoice with payments cannot be changed or cancelled.
    await http()
      .put(`/api/v1/invoices/${invoice.id}`)
      .set(owner)
      .send({ ...body, net: '1', version: partly.version })
      .expect(422);
    await post(
      `/api/v1/invoices/${invoice.id}/cancel`,
      { reason: 'x', version: partly.version },
      422,
    );

    const commercials = (
      await http().get(`/api/v1/projects/${projectId}/commercials`).set(owner).expect(200)
    ).body.data;
    expect(commercials.income).toMatchObject({
      invoicedNet: '1000000.00',
      invoicedGross: '1270000.00',
      received: '1000000.00',
      outstanding: '270000.00',
      notInvoicedNet: null,
    });
    expect(commercials.profitability).toMatchObject({ contractValue: null, actualCost: '0.00' });

    // Reverse the payment; then the invoice can be cancelled.
    await post(`/api/v1/payments/${partly.payments[0]!.id}/reverse`, { reason: 'Rossz számla' });
    await post(`/api/v1/payments/${partly.payments[0]!.id}/reverse`, { reason: 'Újra' }, 422);
    const reversed = (await http().get(`/api/v1/invoices/${invoice.id}`).set(owner).expect(200))
      .body.data as Invoice;
    expect(reversed).toMatchObject({ paid: '0.00', paymentStatus: 'unpaid' });
    const cancelled = await post<Invoice>(`/api/v1/invoices/${invoice.id}/cancel`, {
      reason: 'Hibás összeg',
      version: reversed.version,
    });
    expect(cancelled).toMatchObject({ status: 'cancelled', outstanding: '0.00' });
  });

  it('pays expenses and refuses to void a paid one', async () => {
    const expense = await post<{ id: string; version: number }>('/api/v1/expenses', {
      vendorName: 'Barkácsáruház',
      documentDate: '2026-11-20',
      lines: [
        {
          description: 'Csavar',
          quantity: '1',
          unitCode: 'doboz',
          unitPriceNet: '1000',
          vatRateId: vat27,
          allocation: 'overhead',
        },
      ],
      post: true,
    });
    const paid = await post<{ paymentStatus: string; outstanding: string; version: number }>(
      `/api/v1/expenses/${expense.id}/payments`,
      { amount: '1270', paidOn: '2026-11-20', method: 'cash' },
    );
    expect(paid).toMatchObject({ paymentStatus: 'paid', outstanding: '0.00' });
    await post(`/api/v1/expenses/${expense.id}/void`, { reason: 'x', version: paid.version }, 422);
  });
});
