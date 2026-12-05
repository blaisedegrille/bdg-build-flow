import request from 'supertest';
import { createUser, resetIdentity, signIn } from './support/identity.js';
import { createTestApp, type TestApp } from './support/test-app.js';

type Auth = { Authorization: string };
interface Item {
  kind: string;
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
}

/** Phase 5d: the combined calendar and calendar events. */
describe('calendar (e2e)', () => {
  let t: TestApp;
  let owner: Auth;
  let worker: Auth;
  let bela: string;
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
    bela = (await post<{ id: string }>('/api/v1/employees', { fullName: 'Kovács Béla' })).id;
    await t.db.query('UPDATE users SET employee_id = $1 WHERE id = $2', [bela, workerId]);
    worker = { Authorization: `Bearer ${(await signIn(t.app, 'worker@pelda.hu')).token}` };
  });

  async function post<T>(url: string, body: object, status = 201, auth?: Auth): Promise<T> {
    return (
      await http()
        .post(url)
        .set(auth ?? owner)
        .send(body)
        .expect(status)
    ).body.data as T;
  }

  const calendar = async (auth: Auth, query: string): Promise<Item[]> =>
    (await http().get(`/api/v1/calendar?${query}`).set(auth).expect(200)).body.data as Item[];

  it('combines events, tasks and project dates, each with its own visibility', async () => {
    const customer = await post<{ id: string }>('/api/v1/customers', {
      type: 'individual',
      name: 'Kiss Péter',
      contacts: [],
    });
    const project = await post<{ id: string }>('/api/v1/projects', {
      customerId: customer.id,
      name: 'Tetőcsere',
      plannedStart: '2026-12-07',
      plannedEnd: '2026-12-18',
    });
    await post('/api/v1/tasks', {
      title: 'Cserép rendelés',
      projectId: project.id,
      dueDate: '2026-12-09',
    });
    const event = await post<{ id: string; start: string; end: string; version: number }>(
      '/api/v1/calendar/events',
      {
        type: 'site_visit',
        title: 'Felmérés',
        start: '2026-12-08T09:00:00+01:00',
        end: '2026-12-08T10:30:00+01:00',
        allDay: false,
        projectId: project.id,
        attendeeIds: [],
      },
    );
    expect(event).toMatchObject({ start: '2026-12-08T08:00:00Z', end: '2026-12-08T09:30:00Z' });
    await post('/api/v1/calendar/events', {
      type: 'meeting',
      title: 'Szabadság',
      start: '2026-12-21',
      end: '2026-12-23',
      allDay: true,
      attendeeIds: [bela],
    });
    await post(
      '/api/v1/calendar/events',
      {
        type: 'other',
        title: 'x',
        start: '2026-12-08',
        end: '2026-12-07',
        allDay: true,
        attendeeIds: [],
      },
      400,
    );

    const all = await calendar(owner, 'from=2026-12-01&to=2026-12-31');
    expect(all.map((i) => [i.kind, i.title])).toEqual([
      ['project', 'Tetőcsere'],
      ['event', 'Felmérés'],
      ['task', 'Cserép rendelés'],
      ['event', 'Szabadság'],
    ]);
    expect(all[3]).toMatchObject({ start: '2026-12-21', end: '2026-12-23', allDay: true });
    expect(await calendar(owner, 'from=2026-12-01&to=2026-12-31&kinds=task')).toHaveLength(1);
    await http().get('/api/v1/calendar?from=2026-01-01&to=2026-06-01').set(owner).expect(400);

    // The worker is not on the project: only the event they attend.
    const mine = await calendar(worker, 'from=2026-12-01&to=2026-12-31');
    expect(mine.map((i) => i.title)).toEqual(['Szabadság']);
    await http().get(`/api/v1/calendar/events/${event.id}`).set(worker).expect(404);
    await post(
      '/api/v1/calendar/events',
      {
        type: 'other',
        title: 'y',
        start: '2026-12-08',
        end: '2026-12-08',
        allDay: true,
        attendeeIds: [],
      },
      403,
      worker,
    );

    // Edit with the current version; a stale one is refused.
    const moved = (
      await http()
        .put(`/api/v1/calendar/events/${event.id}`)
        .set(owner)
        .send({
          type: 'site_visit',
          title: 'Felmérés',
          start: '2026-12-10',
          end: '2026-12-10',
          allDay: true,
          projectId: project.id,
          attendeeIds: [bela],
          version: event.version,
        })
        .expect(200)
    ).body.data;
    expect(moved).toMatchObject({ start: '2026-12-10', allDay: true, attendees: [{ id: bela }] });
    await http()
      .put(`/api/v1/calendar/events/${event.id}`)
      .set(owner)
      .send({
        type: 'other',
        title: 'z',
        start: '2026-12-10',
        end: '2026-12-10',
        allDay: true,
        attendeeIds: [],
        version: event.version,
      })
      .expect(409);
    await http().delete(`/api/v1/calendar/events/${event.id}`).set(owner).expect(204);
  });
});
