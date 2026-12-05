import request from 'supertest';
import { createUser, resetIdentity, signIn } from './support/identity.js';
import { createTestApp, first, type TestApp } from './support/test-app.js';

type Auth = { Authorization: string };

describe('cost estimates (e2e)', () => {
  let t: TestApp;
  let owner: Auth;
  let viewer: Auth;
  let m2: string;
  let kg: string;
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp({ THROTTLE_LIMIT: '1000' });
    m2 = first(await t.db.query<{ id: string }[]>(`SELECT id FROM units WHERE code = 'm2'`)).id;
    kg = first(await t.db.query<{ id: string }[]>(`SELECT id FROM units WHERE code = 'kg'`)).id;
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await resetIdentity(t.db);
    await createUser(t.db, { email: 'owner@pelda.hu', roles: ['owner'] });
    await createUser(t.db, { email: 'viewer@pelda.hu', roles: ['viewer'] });
    owner = { Authorization: `Bearer ${(await signIn(t.app, 'owner@pelda.hu')).token}` };
    viewer = { Authorization: `Bearer ${(await signIn(t.app, 'viewer@pelda.hu')).token}` };
  });

  /** The norm library of the engine spec: 60×60 floor tiling. */
  async function library(): Promise<{ template: string; glue: string }> {
    const post = async (url: string, body: object) =>
      (await http().post(url).set(owner).send(body).expect(201)).body.data as { id: string };
    const glue = await post('/api/v1/materials', {
      sku: 'RAG',
      name: 'Ragasztó',
      unitId: kg,
      purchasePrice: '238',
    });
    const grout = await post('/api/v1/materials', {
      sku: 'FUG',
      name: 'Fugázó',
      unitId: kg,
      purchasePrice: '1180.5',
    });
    const tile = await post('/api/v1/materials', {
      sku: 'LAP',
      name: 'Gres lap',
      unitId: m2,
      purchasePrice: '8900',
    });
    const tiler = await post('/api/v1/labor-categories', { code: 'BURK', name: 'Burkoló' });
    await post(`/api/v1/labor-categories/${tiler.id}/rates`, {
      hourlyRate: '6500',
      validFrom: '2020-01-01',
    });
    const helper = await post('/api/v1/labor-categories', { code: 'SEGED', name: 'Segédmunkás' });
    await post(`/api/v1/labor-categories/${helper.id}/rates`, {
      hourlyRate: '3800',
      validFrom: '2020-01-01',
    });
    const cutter = await post('/api/v1/equipment-rate-cards', {
      code: 'VAGO',
      name: 'Vágó',
      rateBasis: 'day',
      rate: '4000',
    });
    const template = await post('/api/v1/work-item-templates', {
      code: '42-001',
      name: 'Padlóburkolás 60×60',
      unitId: m2,
      additionalUnitCost: '150',
      materials: [
        { materialId: glue.id, normQty: '4.5' },
        { materialId: grout.id, normQty: '0.3' },
        { materialId: tile.id, normQty: '1', wastePct: '5' },
      ],
      labor: [
        { laborCategoryId: tiler.id, normHours: '0.8' },
        { laborCategoryId: helper.id, normHours: '0.15' },
      ],
      equipment: [{ rateCardId: cutter.id, usageMode: 'fixed', usageNorm: '1' }],
    });
    return { template: template.id, glue: glue.id };
  }

  it('builds an estimate from the norm library, applies additions and freezes it on finalize', async () => {
    const { template, glue } = await library();
    let e = (
      await http()
        .post('/api/v1/cost-estimates')
        .set(owner)
        .send({ name: 'Fürdőszoba' })
        .expect(201)
    ).body.data;
    expect(e.estimateNo).toMatch(/^KV-\d{4}-0001$/);

    e = (
      await http()
        .post(`/api/v1/cost-estimates/${e.id}/sections`)
        .set(owner)
        .send({ name: 'Burkolás', version: e.revision.version })
        .expect(201)
    ).body.data;
    const section = e.revision.sections[0].id;
    e = (
      await http()
        .post(`/api/v1/cost-estimates/${e.id}/items`)
        .set(owner)
        .send({
          sectionId: section,
          templateId: template,
          quantity: '25',
          version: e.revision.version,
        })
        .expect(201)
    ).body.data;
    expect(e.revision.sections[0].items[0]).toMatchObject({
      name: 'Padlóburkolás 60×60',
      totalCost: '421253.75',
    });

    // A stale version is refused.
    await http()
      .put(`/api/v1/cost-estimates/${e.id}/additions`)
      .set(owner)
      .send({ version: 1, additions: [] })
      .expect(409);

    e = (
      await http()
        .put(`/api/v1/cost-estimates/${e.id}/additions`)
        .set(owner)
        .send({
          version: e.revision.version,
          additions: [
            { kind: 'overhead', method: 'percent', base: 'direct', percent: '10' },
            { kind: 'risk', method: 'percent', base: 'running_total', percent: '3' },
            { kind: 'profit', method: 'percent', base: 'running_total', percent: '15' },
          ],
        })
        .expect(200)
    ).body.data;
    expect(e.revision).toMatchObject({ netPrice: '548872.58', grossPrice: '697068.18' });
    expect(e.revision.sections[0].items[0].sellingTotal).toBe('548872.58');

    // The catalogue moving does not change the estimate.
    await http()
      .post(`/api/v1/materials/${glue}/prices`)
      .set(owner)
      .send({ priceType: 'purchase', unitPrice: '300' })
      .expect(201);
    e = (await http().get(`/api/v1/cost-estimates/${e.id}`).set(owner).expect(200)).body.data;
    expect(e.revision.netPrice).toBe('548872.58');

    // Viewers see selling prices only.
    const seen = (await http().get(`/api/v1/cost-estimates/${e.id}`).set(viewer).expect(200)).body
      .data;
    expect(seen.internal).toBe(false);
    expect(seen.revision.totals).toBeNull();
    expect(seen.revision.sections[0].items[0]).toMatchObject({
      totalCost: null,
      sellingTotal: '548872.58',
    });
    await http().get(`/api/v1/cost-estimates/${e.id}/pdf?variant=internal`).set(viewer).expect(403);

    e = (
      await http()
        .post(`/api/v1/cost-estimates/${e.id}/finalize`)
        .set(owner)
        .send({ version: e.revision.version })
        .expect(201)
    ).body.data;
    expect(e.status).toBe('finalized');
    await http()
      .post(`/api/v1/cost-estimates/${e.id}/sections`)
      .set(owner)
      .send({ name: 'x', version: e.revision.version })
      .expect(422)
      .expect((res) => expect(res.body.errors[0].code).toBe('notDraft'));
    await expect(t.db.query(`UPDATE ce_items SET quantity = 1`)).rejects.toThrow(/finalized/);
    await http().delete(`/api/v1/cost-estimates/${e.id}`).set(owner).expect(422);

    // A new revision copies everything; refreshing picks up today's price.
    e = (await http().post(`/api/v1/cost-estimates/${e.id}/revise`).set(owner).expect(201)).body
      .data;
    expect(e.revision).toMatchObject({ revisionNo: 2, status: 'draft', netPrice: '548872.58' });
    expect(e.revisions.map((r: { status: string }) => r.status)).toEqual(['draft', 'superseded']);
    e = (
      await http()
        .post(`/api/v1/cost-estimates/${e.id}/refresh-prices`)
        .set(owner)
        .send({ version: e.revision.version, materials: true, labor: false, equipment: false })
        .expect(201)
    ).body.data;
    expect(e.revision.sections[0].items[0].materials[0].unitPrice).toBe('300.0000');

    const xlsx = await http().get(`/api/v1/cost-estimates/${e.id}/xlsx`).set(owner).expect(200);
    expect(xlsx.headers['content-type']).toContain('spreadsheetml');
  });

  it('keeps manual items and free lines, and orders items within a section', async () => {
    let e = (
      await http().post('/api/v1/cost-estimates').set(owner).send({ name: 'Kézi' }).expect(201)
    ).body.data;
    e = (
      await http()
        .post(`/api/v1/cost-estimates/${e.id}/sections`)
        .set(owner)
        .send({ name: 'Egyéb', version: e.revision.version })
        .expect(201)
    ).body.data;
    const sectionId = e.revision.sections[0].id;
    e = (
      await http()
        .post(`/api/v1/cost-estimates/${e.id}/items`)
        .set(owner)
        .send({
          sectionId,
          name: 'Bontás',
          unitId: m2,
          quantity: '3',
          pricingMode: 'manual',
          unitLaborCost: '1000.5',
          unitMaterialCost: '200',
          laborHoursPerUnit: '1.5',
          version: e.revision.version,
        })
        .expect(201)
    ).body.data;
    e = (
      await http()
        .post(`/api/v1/cost-estimates/${e.id}/items`)
        .set(owner)
        .send({
          sectionId,
          name: 'Takarítás',
          unitId: m2,
          quantity: '1',
          materials: [{ name: 'Zsák', unitCode: 'db', normQty: '2', unitPrice: '150' }],
          version: e.revision.version,
        })
        .expect(201)
    ).body.data;
    const [first_, second] = e.revision.sections[0].items;
    expect(first_).toMatchObject({ totalCost: '3601.50', laborHours: '4.5000' });
    expect(second.materials[0]).toMatchObject({ priceSource: 'manual', totalCost: '300.00' });

    e = (
      await http()
        .post(`/api/v1/cost-estimates/${e.id}/items/${second.id}/move`)
        .set(owner)
        .send({ direction: 'up', version: e.revision.version })
        .expect(201)
    ).body.data;
    expect(e.revision.sections[0].items.map((i: { name: string }) => i.name)).toEqual([
      'Takarítás',
      'Bontás',
    ]);

    await http()
      .post(`/api/v1/cost-estimates/${e.id}/finalize`)
      .set(owner)
      .send({ version: e.revision.version })
      .expect(201);
    const copy = (
      await http().post(`/api/v1/cost-estimates/${e.id}/duplicate`).set(owner).expect(201)
    ).body.data;
    expect(copy).toMatchObject({ status: 'draft', name: 'Kézi (másolat)' });
    expect(copy.revision.netPrice).toBe(e.revision.netPrice);
  });
});
