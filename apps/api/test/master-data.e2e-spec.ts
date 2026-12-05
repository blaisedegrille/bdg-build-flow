import request from 'supertest';
import { createUser, resetIdentity, signIn } from './support/identity.js';
import { createTestApp, first, type TestApp } from './support/test-app.js';

type Auth = { Authorization: string };

describe('master data (e2e)', () => {
  let t: TestApp;
  let owner: Auth;
  let worker: Auth;
  let viewer: Auth;
  let kg: string;
  let m2: string;
  const http = () => request(t.app.getHttpServer());

  async function id(sql: string): Promise<string> {
    return first(await t.db.query<{ id: string }[]>(sql)).id;
  }

  beforeAll(async () => {
    t = await createTestApp({ THROTTLE_LIMIT: '1000' });
    kg = await id(`SELECT id FROM units WHERE code = 'kg'`);
    m2 = await id(`SELECT id FROM units WHERE code = 'm2'`);
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await resetIdentity(t.db);
    await createUser(t.db, { email: 'owner@pelda.hu', roles: ['owner'] });
    await createUser(t.db, { email: 'worker@pelda.hu', roles: ['worker'] });
    await createUser(t.db, { email: 'viewer@pelda.hu', roles: ['viewer'] });
    owner = { Authorization: `Bearer ${(await signIn(t.app, 'owner@pelda.hu')).token}` };
    worker = { Authorization: `Bearer ${(await signIn(t.app, 'worker@pelda.hu')).token}` };
    viewer = { Authorization: `Bearer ${(await signIn(t.app, 'viewer@pelda.hu')).token}` };
  });

  async function supplier(name = 'Építőanyag Kft.', taxNumber?: string): Promise<string> {
    const res = await http()
      .post('/api/v1/suppliers')
      .set(owner)
      .send({ name, kind: 'supplier', taxNumber })
      .expect(201);
    return res.body.data.id as string;
  }

  async function material(
    sku: string,
    extra: Record<string, unknown> = {},
  ): Promise<{ id: string; version: number }> {
    const res = await http()
      .post('/api/v1/materials')
      .set(owner)
      .send({ sku, name: `Anyag ${sku}`, unitId: kg, ...extra })
      .expect(201);
    return res.body.data as { id: string; version: number };
  }

  it('manages suppliers with unique tax numbers and protects used ones', async () => {
    const id1 = await supplier('Építőanyag Kft.', '12345678-2-41');
    await http()
      .post('/api/v1/suppliers')
      .set(owner)
      .send({ name: 'Másik', kind: 'supplier', taxNumber: '12345678241' })
      .expect(409)
      .expect((res) =>
        expect(res.body.errors[0]).toMatchObject({ field: 'taxNumber', code: 'taken' }),
      );

    const list = await http().get('/api/v1/suppliers?search=epitoanyag').set(owner).expect(200);
    expect(list.body.data.map((s: { id: string }) => s.id)).toEqual([id1]);

    await material('CEM-01', { defaultSupplierId: id1 });
    await http()
      .delete(`/api/v1/suppliers/${id1}`)
      .set(owner)
      .expect(422)
      .expect((res) => expect(res.body.errors[0].code).toBe('inUse'));

    const unused = await supplier('Fuvaros Bt.');
    await http().delete(`/api/v1/suppliers/${unused}`).set(owner).expect(204);
    await http().get(`/api/v1/suppliers/${unused}`).set(owner).expect(404);

    // Workers may not see suppliers.
    await http().get('/api/v1/suppliers').set(worker).expect(403);
  });

  it('keeps an append-only price history and caches the current default price', async () => {
    const sup = await supplier();
    const m = await material('RAG-01', { purchasePrice: '1200', sellingPrice: '1500' });
    const got = await http().get(`/api/v1/materials/${m.id}`).set(owner).expect(200);
    expect(got.body.data).toMatchObject({
      currentPurchasePrice: '1200.0000',
      defaultSellingPrice: '1500.0000',
    });

    // An unchanged price in the edit form adds no history row; a changed one does.
    const v1 = got.body.data.version as number;
    const upd = await http()
      .patch(`/api/v1/materials/${m.id}`)
      .set(owner)
      .send({ version: v1, purchasePrice: '1200.00', name: 'Csemperagasztó C2TE' })
      .expect(200);
    await http()
      .patch(`/api/v1/materials/${m.id}`)
      .set(owner)
      .send({ version: upd.body.data.version, purchasePrice: '1290' })
      .expect(200);

    // A backdated price does not override a newer one; a supplier price leaves the default alone.
    await http()
      .post(`/api/v1/materials/${m.id}/prices`)
      .set(owner)
      .send({ priceType: 'purchase', unitPrice: '999', validFrom: '2020-01-01' })
      .expect(201);
    const supplied = await http()
      .post(`/api/v1/materials/${m.id}/prices`)
      .set(owner)
      .send({ priceType: 'purchase', supplierId: sup, unitPrice: '1180' })
      .expect(201);
    expect(supplied.body.data.currentPurchasePrice).toBe('1290.0000');
    expect(supplied.body.data.suppliers[0]).toMatchObject({
      supplier: { id: sup },
      lastPrice: '1180.0000',
    });

    await http()
      .post(`/api/v1/materials/${m.id}/prices`)
      .set(owner)
      .send({ priceType: 'purchase', unitPrice: '1', validFrom: '2999-01-01' })
      .expect(400)
      .expect((res) =>
        expect(res.body.errors[0]).toMatchObject({ field: 'validFrom', code: 'future' }),
      );
    await http()
      .post(`/api/v1/materials/${m.id}/prices`)
      .set(owner)
      .send({ priceType: 'selling', supplierId: sup, unitPrice: '1' })
      .expect(400);

    const prices = await http().get(`/api/v1/materials/${m.id}/prices`).set(owner).expect(200);
    // Newest first; the two prices recorded on creation share a timestamp and sort by id.
    expect(prices.body.data.map((p: { unitPrice: string }) => p.unitPrice)).toEqual([
      '1180.0000',
      '1290.0000',
      '1500.0000',
      '1200.0000',
      '999.0000',
    ]);
    expect(prices.body.data).toHaveLength(5);

    // The database refuses to rewrite history.
    await expect(t.db.query('UPDATE material_prices SET unit_price = 0')).rejects.toThrow(
      /append-only/,
    );
    await expect(t.db.query('DELETE FROM material_prices')).rejects.toThrow(/append-only/);

    // Workers may read the catalogue but not change it.
    await http().get('/api/v1/materials').set(worker).expect(200);
    await http()
      .post(`/api/v1/materials/${m.id}/prices`)
      .set(worker)
      .send({ priceType: 'purchase', unitPrice: '1' })
      .expect(403);
  });

  it('rejects duplicate SKUs and filters by category subtree', async () => {
    const root = await http()
      .post('/api/v1/material-categories')
      .set(owner)
      .send({ name: 'Burkolás' })
      .expect(201);
    const child = await http()
      .post('/api/v1/material-categories')
      .set(owner)
      .send({ name: 'Ragasztók', parentId: root.body.data.id })
      .expect(201);
    await http()
      .patch(`/api/v1/material-categories/${root.body.data.id}`)
      .set(owner)
      .send({ name: 'Burkolás', parentId: child.body.data.id, version: root.body.data.version })
      .expect(400)
      .expect((res) => expect(res.body.errors[0].code).toBe('cycle'));

    const a = await material('RAG-01', { categoryId: child.body.data.id });
    await material('FUG-01');
    await http()
      .post('/api/v1/materials')
      .set(owner)
      .send({ sku: 'rag-01', name: 'Másik', unitId: kg })
      .expect(409);

    const filtered = await http()
      .get(`/api/v1/materials?categoryId=${root.body.data.id}`)
      .set(owner)
      .expect(200);
    expect(filtered.body.data.map((x: { id: string }) => x.id)).toEqual([a.id]);
    await http().delete(`/api/v1/material-categories/${child.body.data.id}`).set(owner).expect(422);
  });

  it('builds the norm library and hides rates from users without internal-cost access', async () => {
    const tiler = await http()
      .post('/api/v1/labor-categories')
      .set(owner)
      .send({ code: 'BURK', name: 'Burkoló' })
      .expect(201);
    const withRate = await http()
      .post(`/api/v1/labor-categories/${tiler.body.data.id}/rates`)
      .set(owner)
      .send({ hourlyRate: '6500', validFrom: '2026-01-01' })
      .expect(201);
    expect(withRate.body.data.currentRate).toBe('6500.0000');
    await http()
      .post(`/api/v1/labor-categories/${tiler.body.data.id}/rates`)
      .set(owner)
      .send({ hourlyRate: '9900', validFrom: '2999-01-01' })
      .expect(201)
      .expect((res) => expect(res.body.data.currentRate).toBe('6500.0000'));

    const cutter = await http()
      .post('/api/v1/equipment-rate-cards')
      .set(owner)
      .send({ code: 'VAGO', name: 'Csempevágó', rateBasis: 'day', rate: '4000' })
      .expect(201);
    const wc = await http()
      .post('/api/v1/work-categories')
      .set(owner)
      .send({ code: '42', name: 'Hideg- és melegburkolás' })
      .expect(201);
    const glue = await material('RAG-01', { purchasePrice: '250' });
    const tiles = await material('LAP-01', { unitId: m2 });

    const created = await http()
      .post('/api/v1/work-item-templates')
      .set(owner)
      .send({
        code: '42-001',
        name: 'Padlóburkolás 60×60',
        unitId: m2,
        workCategoryId: wc.body.data.id,
        materials: [
          { materialId: glue.id, normQty: '4.5' },
          { materialId: tiles.id, normQty: '1', wastePct: '5' },
        ],
        labor: [{ laborCategoryId: tiler.body.data.id, normHours: '0.8' }],
        equipment: [{ rateCardId: cutter.body.data.id, usageMode: 'fixed', usageNorm: '1' }],
      })
      .expect(201);
    const tpl = created.body.data;
    expect(tpl).toMatchObject({ materialCount: 2, laborHours: '0.800000' });
    expect(tpl.materials[0]).toMatchObject({
      sku: 'RAG-01',
      normQty: '4.500000',
      currentPrice: '250.0000',
    });

    // Duplicate component lines are refused; the version guards concurrent edits.
    await http()
      .patch(`/api/v1/work-item-templates/${tpl.id}`)
      .set(owner)
      .send({
        code: '42-001',
        name: 'Padlóburkolás',
        unitId: m2,
        version: tpl.version,
        materials: [
          { materialId: glue.id, normQty: '4.5' },
          { materialId: glue.id, normQty: '1' },
        ],
        labor: [],
        equipment: [],
      })
      .expect(400)
      .expect((res) =>
        expect(res.body.errors[0]).toMatchObject({ field: 'materials.1', code: 'duplicate' }),
      );
    await http()
      .patch(`/api/v1/work-item-templates/${tpl.id}`)
      .set(owner)
      .send({
        code: '42-001',
        name: 'x',
        unitId: m2,
        version: 99,
        materials: [],
        labor: [],
        equipment: [],
      })
      .expect(409);

    // Viewers see the library but not the internal rates.
    const labor = await http().get('/api/v1/labor-categories').set(viewer).expect(200);
    expect(labor.body.data[0]).toMatchObject({ code: 'BURK', currentRate: null, rates: [] });
    const cards = await http().get('/api/v1/equipment-rate-cards').set(viewer).expect(200);
    expect(cards.body.data[0].rate).toBeNull();
    await http().get(`/api/v1/work-item-templates/${tpl.id}`).set(viewer).expect(200);
    await http()
      .post('/api/v1/work-categories')
      .set(viewer)
      .send({ code: '43', name: 'Festés' })
      .expect(403);

    // A work category with templates cannot be deleted.
    await http().delete(`/api/v1/work-categories/${wc.body.data.id}`).set(owner).expect(422);
    await http().delete(`/api/v1/work-item-templates/${tpl.id}`).set(owner).expect(204);
    await http().delete(`/api/v1/work-categories/${wc.body.data.id}`).set(owner).expect(204);
  });
});
