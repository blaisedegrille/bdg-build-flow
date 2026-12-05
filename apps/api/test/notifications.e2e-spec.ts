import request from 'supertest';
import { NotificationJobs } from '../src/modules/notifications/notification-jobs.js';
import { createUser, resetIdentity, signIn } from './support/identity.js';
import { createTestApp, first, type TestApp } from './support/test-app.js';

type Auth = { Authorization: string };

/** Phase 6b: event notifications, the inbox and the scheduled checks. */
describe('notifications (e2e)', () => {
  let t: TestApp;
  let owner: Auth;
  let worker: Auth;
  let belaId: string;
  let projectId: string;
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
    belaId = (await post('/api/v1/employees', { fullName: 'Kovács Béla' })).id;
    await t.db.query('UPDATE users SET employee_id = $1 WHERE id = $2', [belaId, workerId]);
    worker = { Authorization: `Bearer ${(await signIn(t.app, 'worker@pelda.hu')).token}` };
    const customer = await post('/api/v1/customers', {
      type: 'individual',
      name: 'Kiss Péter',
      contacts: [],
    });
    projectId = (await post('/api/v1/projects', { customerId: customer.id, name: 'Tetőcsere' })).id;
    await http()
      .post(`/api/v1/projects/${projectId}/members`)
      .set(owner)
      .send({ employeeId: belaId })
      .expect(201);
  });

  const inbox = async (auth: Auth) =>
    (await http().get('/api/v1/notifications').set(auth).expect(200)).body as {
      data: { id: string; type: string; title: string; entityId: string; readAt: string | null }[];
      meta: { total: number };
    };

  it('notifies assignees and task creators, and keeps the inbox per user', async () => {
    const task = (
      await http()
        .post('/api/v1/tasks')
        .set(owner)
        .send({ projectId, title: 'Lécezés', assigneeIds: [belaId] })
        .expect(201)
    ).body.data;

    const mine = await inbox(worker);
    expect(mine.data).toMatchObject([
      { type: 'task.assigned', title: 'Új feladat: Lécezés', entityId: task.id, readAt: null },
    ]);
    // The one who made the change is not told about it.
    expect((await inbox(owner)).meta.total).toBe(0);

    await http()
      .post(`/api/v1/tasks/${task.id}/comments`)
      .set(worker)
      .send({ body: 'Holnap kezdem.' })
      .expect(201);
    expect((await inbox(owner)).data.map((n) => n.type)).toEqual(['task.commented']);

    const count = () =>
      http()
        .get('/api/v1/notifications/unread-count')
        .set(worker)
        .expect(200)
        .then((r) => r.body.data.unread as number);
    expect(await count()).toBe(1);
    // Someone else's notification is not found.
    const ownerNote = first((await inbox(owner)).data);
    await http().post(`/api/v1/notifications/${ownerNote.id}/read`).set(worker).expect(404);
    await http()
      .post(`/api/v1/notifications/${first(mine.data).id}/read`)
      .set(worker)
      .expect(204);
    expect(await count()).toBe(0);
    await http().post('/api/v1/notifications/read-all').set(owner).expect(204);
    const unread = await http().get('/api/v1/notifications?unreadOnly=true').set(owner).expect(200);
    expect(unread.body.meta.total).toBe(0);
  });

  it('runs the scheduled checks once per period', async () => {
    const [{ yesterday }] = (await t.db.query(
      `SELECT ((now() AT TIME ZONE 'Europe/Budapest')::date - 1)::text AS yesterday`,
    )) as [{ yesterday: string }];
    await http()
      .post('/api/v1/tasks')
      .set(owner)
      .send({ projectId, title: 'Bádogozás', dueDate: yesterday, assigneeIds: [belaId] })
      .expect(201);
    await http().post('/api/v1/notifications/read-all').set(worker).expect(204);

    const jobs = t.app.get(NotificationJobs);
    const run1 = await jobs.runAll();
    expect(run1?.['taskOverdue']).toBe(1);
    const run2 = await jobs.runAll();
    expect(run2?.['taskOverdue']).toBe(0);

    const unread = await http()
      .get('/api/v1/notifications?unreadOnly=true')
      .set(worker)
      .expect(200);
    expect(unread.body.data).toMatchObject([
      { type: 'task.overdue', title: 'Lejárt határidő: Bádogozás' },
    ]);
  });
});
