import request from 'supertest';
import { createUser, resetIdentity, signIn } from './support/identity.js';
import { createTestApp, type TestApp } from './support/test-app.js';

type Auth = { Authorization: string };
const PDF = Buffer.from('%PDF-1.7\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF\n');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

/** Phase 6a: the document library, versions, links and access. */
describe('documents (e2e)', () => {
  let t: TestApp;
  let owner: Auth;
  let worker: Auth;
  let projectId: string;
  let otherProjectId: string;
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
    const workerId = await createUser(t.db, { email: 'worker@pelda.hu', roles: ['worker'] });
    owner = { Authorization: `Bearer ${(await signIn(t.app, 'owner@pelda.hu')).token}` };
    const post = async (url: string, body: object) =>
      (await http().post(url).set(owner).send(body).expect(201)).body.data as { id: string };
    const bela = await post('/api/v1/employees', { fullName: 'Kovács Béla' });
    await t.db.query('UPDATE users SET employee_id = $1 WHERE id = $2', [bela.id, workerId]);
    worker = { Authorization: `Bearer ${(await signIn(t.app, 'worker@pelda.hu')).token}` };
    const customer = await post('/api/v1/customers', {
      type: 'individual',
      name: 'Kiss Péter',
      contacts: [],
    });
    projectId = (await post('/api/v1/projects', { customerId: customer.id, name: 'Tetőcsere' })).id;
    otherProjectId = (await post('/api/v1/projects', { customerId: customer.id, name: 'Másik' }))
      .id;
    await http()
      .post(`/api/v1/projects/${projectId}/members`)
      .set(owner)
      .send({ employeeId: bela.id })
      .expect(201);
  });

  const upload = (
    auth: Auth,
    fields: Record<string, string>,
    file = PDF,
    name = 'Szerződés.pdf',
  ) => {
    let r = http().post('/api/v1/documents').set(auth);
    for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
    return r.attach('file', file, name);
  };

  it('uploads, versions, downloads and scopes documents to projects', async () => {
    const created = (
      await upload(owner, { entityType: 'project', entityId: projectId }).expect(201)
    ).body.data;
    expect(created).toMatchObject({
      title: 'Szerződés',
      versionCount: 1,
      current: { fileName: 'Szerződés.pdf', mimeType: 'application/pdf' },
      links: [{ entityType: 'project', entityId: projectId }],
    });
    await upload(owner, { entityType: 'project', entityId: otherProjectId }, PNG, 'kep.png').expect(
      201,
    );
    // Content decides the type, not the name.
    await upload(owner, {}, Buffer.from('<script>alert(1)</script>'), 'x.pdf').expect(400);

    const v2 = (
      await http()
        .post(`/api/v1/documents/${created.id}/versions`)
        .set(owner)
        .field('comment', 'Aláírt példány')
        .attach('file', PDF, 'Szerződés aláírt.pdf')
        .expect(201)
    ).body.data;
    expect(v2).toMatchObject({ versionCount: 2, current: { versionNo: 2 } });

    const file = await http()
      .get(`/api/v1/documents/${created.id}/download`)
      .set(owner)
      .expect(200);
    expect(file.headers['content-disposition']).toContain('attachment');
    expect(file.headers['x-content-type-options']).toBe('nosniff');

    // The worker is a member of the first project only.
    const seen = (await http().get('/api/v1/documents').set(worker).expect(200)).body.data as {
      id: string;
    }[];
    expect(seen.map((d) => d.id)).toEqual([created.id]);
    await upload(worker, { entityType: 'project', entityId: otherProjectId }).expect(404);
    await upload(worker, {}).expect(403);
    const own = (await upload(worker, { entityType: 'project', entityId: projectId }).expect(201))
      .body.data;

    const byProject = (
      await http()
        .get(`/api/v1/documents?entityType=project&entityId=${projectId}`)
        .set(owner)
        .expect(200)
    ).body;
    expect(byProject.meta.total).toBe(2);

    await http().delete(`/api/v1/documents/${own.id}`).set(worker).expect(204);
    await http().get(`/api/v1/documents/${own.id}`).set(owner).expect(404);
  });
});
