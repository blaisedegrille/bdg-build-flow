import request from 'supertest';
import { PdfRenderer } from '../src/modules/pdf/pdf-renderer.js';
import { createUser, resetIdentity, signIn } from './support/identity.js';
import { createTestApp, first, type TestApp } from './support/test-app.js';

type Auth = { Authorization: string };

/** Chromium is not needed for the workflow: a fake renderer returns a minimal PDF. */
const fakePdf = {
  render: vi.fn(async (html: string) => Buffer.from(`%PDF-1.7\n% ${html.length}\n%%EOF\n`)),
};

describe('quotations (e2e)', () => {
  let t: TestApp;
  let owner: Auth;
  let worker: Auth;
  let m2: string;
  let db: string;
  let vat27: string;
  let vat5: string;
  const http = () => request(t.app.getHttpServer());

  async function id(sql: string): Promise<string> {
    return first(await t.db.query<{ id: string }[]>(sql)).id;
  }

  beforeAll(async () => {
    t = await createTestApp({ THROTTLE_LIMIT: '1000' }, [
      { provide: PdfRenderer, useValue: fakePdf },
    ]);
    m2 = await id(`SELECT id FROM units WHERE code = 'm2'`);
    db = await id(`SELECT id FROM units WHERE code = 'db'`);
    vat27 = await id(`SELECT id FROM vat_rates WHERE code = '27'`);
    vat5 = await id(`SELECT id FROM vat_rates WHERE code = '5'`);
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
  });

  async function customer(): Promise<string> {
    const res = await http()
      .post('/api/v1/customers')
      .set(owner)
      .send({ type: 'individual', name: 'Szabó Péter', contacts: [] })
      .expect(201);
    return res.body.data.id as string;
  }

  const lines = () => [
    { description: 'Burkolás', quantity: '24.5', unitId: m2, unitPrice: '8500', vatRateId: vat27 },
    { description: 'Anyag', quantity: '10', unitId: db, unitPrice: '1234.5', vatRateId: vat5 },
  ];

  it('prices a draft on the server, sends it locked, and revises it', async () => {
    const customerId = await customer();
    const created = await http()
      .post('/api/v1/quotations')
      .set(owner)
      .send({ customerId, title: 'Fürdőszoba felújítás', items: lines() })
      .expect(201);
    const q = created.body.data;
    expect(q.quotationNo).toMatch(/^AJ-\d{4}-0001$/);
    expect(q.status).toBe('draft');
    expect(q.revision).toMatchObject({
      revisionNo: 1,
      subtotal: '220595.00',
      netTotal: '220595.00',
      vatTotal: '56844.75', // 208250 × 27% = 56227.50; 12345 × 5% = 617.25
      grossTotal: '277439.75',
    });

    // Whole-number units reject fractions; quantities must be positive.
    await http()
      .patch(`/api/v1/quotations/${q.id}`)
      .set(owner)
      .send({ version: q.revision.version, items: [{ ...lines()[1], quantity: '1.5' }] })
      .expect(400)
      .expect((res) =>
        expect(res.body.errors[0]).toMatchObject({
          field: 'items.0.quantity',
          code: 'wholeNumber',
        }),
      );

    const saved = await http()
      .patch(`/api/v1/quotations/${q.id}`)
      .set(owner)
      .send({
        version: q.revision.version,
        discountType: 'amount',
        discountValue: '100',
        title: 'Fürdő',
      })
      .expect(200);
    expect(saved.body.data.title).toBe('Fürdő');
    expect(saved.body.data.revision.discountTotal).toBe('100.00');
    expect(saved.body.data.revision.netTotal).toBe('220495.00');

    await http()
      .post(`/api/v1/quotations/${q.id}/send`)
      .set(owner)
      .send({ version: q.revision.version })
      .expect(409); // stale version
    const sent = await http()
      .post(`/api/v1/quotations/${q.id}/send`)
      .set(owner)
      .send({ version: saved.body.data.revision.version })
      .expect(200);
    expect(sent.body.data.status).toBe('sent');
    expect(sent.body.data.revision.hasPdf).toBe(true);
    expect(sent.body.data.revision.lockedAt).not.toBeNull();
    expect(fakePdf.render).toHaveBeenCalled();

    // A sent revision cannot be edited, and the database refuses too.
    await http()
      .patch(`/api/v1/quotations/${q.id}`)
      .set(owner)
      .send({ version: sent.body.data.revision.version, title: 'x' })
      .expect(422)
      .expect((res) => expect(res.body.errors[0].code).toBe('notDraft'));
    await expect(
      t.db.query(`UPDATE quotation_items SET unit_price = 1 WHERE revision_id = $1`, [
        sent.body.data.revision.id,
      ]),
    ).rejects.toThrow(/locked/);
    await expect(
      t.db.query(`UPDATE quotation_revisions SET net_total = 1 WHERE id = $1`, [
        sent.body.data.revision.id,
      ]),
    ).rejects.toThrow(/locked/);

    const pdf = await http().get(`/api/v1/quotations/${q.id}/pdf`).set(owner).expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.headers['content-disposition']).toContain('AJ-');

    const revised = await http()
      .post(`/api/v1/quotations/${q.id}/revise`)
      .set(owner)
      .send({ version: sent.body.data.revision.version })
      .expect(200);
    expect(revised.body.data.revision).toMatchObject({
      revisionNo: 2,
      status: 'draft',
      netTotal: '220495.00',
    });
    expect(revised.body.data.revisions.map((r: { status: string }) => r.status)).toEqual([
      'draft',
      'superseded',
    ]);

    const sent2 = await http()
      .post(`/api/v1/quotations/${q.id}/send`)
      .set(owner)
      .send({ version: revised.body.data.revision.version })
      .expect(200);
    const accepted = await http()
      .post(`/api/v1/quotations/${q.id}/decision`)
      .set(owner)
      .send({ version: sent2.body.data.revision.version, decision: 'accepted', note: 'Aláírva' })
      .expect(200);
    expect(accepted.body.data).toMatchObject({
      status: 'accepted',
      acceptedRevisionId: sent2.body.data.revision.id,
    });
    await http()
      .post(`/api/v1/quotations/${q.id}/revise`)
      .set(owner)
      .send({ version: accepted.body.data.revision.version })
      .expect(422);

    // Sent quotations are kept; a never-sent copy can be deleted.
    await http().delete(`/api/v1/quotations/${q.id}`).set(owner).expect(422);
    const copy = await http().post(`/api/v1/quotations/${q.id}/duplicate`).set(owner).expect(201);
    expect(copy.body.data).toMatchObject({
      status: 'draft',
      revision: { revisionNo: 1, netTotal: '220495.00' },
    });
    expect(copy.body.data.quotationNo).not.toBe(q.quotationNo);
    await http().delete(`/api/v1/quotations/${copy.body.data.id}`).set(owner).expect(204);
    const list = await http().get('/api/v1/quotations').set(owner).expect(200);
    expect(list.body.data.map((x: { id: string }) => x.id)).toEqual([q.id]);
  });

  it('requires a project for change orders and refuses users without access', async () => {
    const customerId = await customer();
    await http()
      .post('/api/v1/quotations')
      .set(owner)
      .send({ customerId, title: 'Pótmunka', kind: 'change_order' })
      .expect(400);
    await http()
      .post('/api/v1/quotations')
      .set(owner)
      .send({ customerId, title: 'Üres' })
      .expect(201)
      .then((res) =>
        http()
          .post(`/api/v1/quotations/${res.body.data.id}/send`)
          .set(owner)
          .send({ version: res.body.data.revision.version })
          .expect(422)
          .expect((r) => expect(r.body.errors[0].code).toBe('noItems')),
      );
    await http().get('/api/v1/quotations').set(worker).expect(403);
  });
});
