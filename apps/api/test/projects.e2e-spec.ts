import request from 'supertest';
import { createUser, resetIdentity, signIn } from './support/identity.js';
import { createTestApp, first, type TestApp } from './support/test-app.js';

type Auth = { Authorization: string };

describe('customers, projects, tasks and project access (e2e)', () => {
  let t: TestApp;
  let owner: Auth;
  let manager: Auth;
  let worker: Auth;
  let workerEmployeeId: string;
  let otherEmployeeId: string;
  const http = () => request(t.app.getHttpServer());

  async function employee(fullName: string): Promise<string> {
    return first(
      await t.db.query<{ id: string }[]>(
        'INSERT INTO employees (full_name) VALUES ($1) RETURNING id',
        [fullName],
      ),
    ).id;
  }

  beforeAll(async () => {
    t = await createTestApp({ THROTTLE_LIMIT: '1000' });
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await resetIdentity(t.db);
    await createUser(t.db, { email: 'owner@pelda.hu', roles: ['owner'] });
    await createUser(t.db, { email: 'pm@pelda.hu', roles: ['project_manager'] });
    const workerUserId = await createUser(t.db, { email: 'worker@pelda.hu', roles: ['worker'] });
    workerEmployeeId = await employee('Kőműves Kelemen');
    otherEmployeeId = await employee('Villany Vilmos');
    await t.db.query('UPDATE users SET employee_id = $1 WHERE id = $2', [
      workerEmployeeId,
      workerUserId,
    ]);
    owner = { Authorization: `Bearer ${(await signIn(t.app, 'owner@pelda.hu')).token}` };
    manager = { Authorization: `Bearer ${(await signIn(t.app, 'pm@pelda.hu')).token}` };
    worker = { Authorization: `Bearer ${(await signIn(t.app, 'worker@pelda.hu')).token}` };
  });

  async function customer(name = 'Kovács János', taxNumber?: string): Promise<string> {
    const res = await http()
      .post('/api/v1/customers')
      .set(manager)
      .send({
        type: taxNumber ? 'company' : 'individual',
        name,
        taxNumber,
        contacts: [
          { name: 'Kovács Éva', role: 'feleség', email: null, phone: null, isPrimary: false },
        ],
      })
      .expect(201);
    return res.body.data.id as string;
  }

  async function project(customerId: string, name: string, memberIds: string[] = []) {
    const res = await http()
      .post('/api/v1/projects')
      .set(manager)
      .send({ name, customerId, memberIds, plannedStart: '2026-03-01', plannedEnd: '2026-06-30' })
      .expect(201);
    return res.body.data as {
      id: string;
      projectNo: string;
      version: number;
      status: { category: string };
    };
  }

  it('manages customers: accent-insensitive search, unique tax numbers, contacts and notes', async () => {
    const id = await customer('Építő Kft.', '12345678-2-41');
    await http()
      .post('/api/v1/customers')
      .set(manager)
      .send({ type: 'company', name: 'Másik', taxNumber: '12345678241' })
      .expect(409);

    const found = await http().get('/api/v1/customers?search=epito').set(manager).expect(200);
    expect(found.body.data.map((c: { id: string }) => c.id)).toEqual([id]);
    expect(found.body.data[0].primaryContact).toBe('Kovács Éva');

    const detail = (await http().get(`/api/v1/customers/${id}`).set(manager).expect(200)).body.data;
    await http()
      .patch(`/api/v1/customers/${id}`)
      .set(manager)
      .send({
        version: detail.version,
        contacts: [
          { ...detail.contacts[0], isPrimary: false },
          { name: 'Új Kontakt', role: null, email: 'uj@pelda.hu', phone: null, isPrimary: true },
        ],
      })
      .expect(200);
    const updated = (await http().get(`/api/v1/customers/${id}`).set(manager)).body.data;
    expect(
      updated.contacts.map((c: { name: string; isPrimary: boolean }) => [c.name, c.isPrimary]),
    ).toEqual([
      ['Új Kontakt', true],
      ['Kovács Éva', false],
    ]);
    expect(updated.contacts[1].id).toBe(detail.contacts[0].id);

    // Sent twice with the same client id (an offline retry): stored once.
    const clientRef = '0195f3a0-0000-7000-8000-000000000001';
    for (let i = 0; i < 2; i++) {
      await http()
        .post(`/api/v1/customers/${id}/notes`)
        .set(manager)
        .send({ body: 'Hétvégén nem elérhető.', clientRef })
        .expect(201);
    }
    expect((await http().get(`/api/v1/customers/${id}/notes`).set(owner)).body.data).toHaveLength(
      1,
    );
    await http().get('/api/v1/customers').set(worker).expect(403);
  });

  it('numbers projects, records status history and blocks deleting customers with projects', async () => {
    const customerId = await customer();
    const first_ = await project(customerId, 'Fürdőszoba felújítás');
    const second = await project(customerId, 'Konyha');
    const year = new Date().getFullYear();
    expect(first_.projectNo).toBe(`PR-${year}-0001`);
    expect(second.projectNo).toBe(`PR-${year}-0002`);
    expect(first_.status.category).toBe('lead');

    const statuses = (await http().get('/api/v1/project-statuses').set(manager)).body.data;
    const active = statuses.find((s: { category: string }) => s.category === 'active');
    const changed = await http()
      .post(`/api/v1/projects/${first_.id}/status`)
      .set(manager)
      .send({ version: first_.version, statusId: active.id, comment: 'Anyag megérkezett' })
      .expect(200);
    expect(changed.body.data.actualStart).toBe(new Date().toISOString().slice(0, 10));
    await http()
      .post(`/api/v1/projects/${first_.id}/status`)
      .set(manager)
      .send({ version: first_.version, statusId: active.id })
      .expect(409);
    const history = (await http().get(`/api/v1/projects/${first_.id}/status-history`).set(manager))
      .body.data;
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({ to: { id: active.id }, comment: 'Anyag megérkezett' });

    await http().delete(`/api/v1/customers/${customerId}`).set(owner).expect(422);
    await http()
      .patch(`/api/v1/projects/${second.id}`)
      .set(manager)
      .send({ version: second.version, plannedEnd: '2026-01-01' })
      .expect(400);
  });

  it('shows workers only their assigned projects, phases and tasks', async () => {
    const customerId = await customer();
    const mine = await project(customerId, 'Saját munka', [workerEmployeeId]);
    const other = await project(customerId, 'Más munka', [otherEmployeeId]);
    const viaPhase = await project(customerId, 'Fázison keresztül');
    await http()
      .post(`/api/v1/projects/${viaPhase.id}/phases`)
      .set(manager)
      .send({ name: 'Falazás', responsibleEmployeeId: workerEmployeeId })
      .expect(201);

    const list = await http().get('/api/v1/projects').set(worker).expect(200);
    expect(list.body.data.map((p: { id: string }) => p.id).sort()).toEqual(
      [mine.id, viaPhase.id].sort(),
    );
    expect(list.body.meta.total).toBe(2);
    await http().get(`/api/v1/projects/${other.id}`).set(worker).expect(404);
    await http().get(`/api/v1/projects/${other.id}/phases`).set(worker).expect(404);
    await http()
      .patch(`/api/v1/projects/${mine.id}`)
      .set(worker)
      .send({ version: mine.version, name: 'x' })
      .expect(403);

    // Workers may post notes on their projects but not on others.
    await http()
      .post(`/api/v1/projects/${mine.id}/notes`)
      .set(worker)
      .send({ body: 'Csempe elfogyott.' })
      .expect(201);
    await http()
      .post(`/api/v1/projects/${other.id}/notes`)
      .set(worker)
      .send({ body: 'x' })
      .expect(404);

    const otherTask = await http()
      .post('/api/v1/tasks')
      .set(manager)
      .send({ title: 'Villanyterv', projectId: other.id })
      .expect(201);
    const assignedTask = await http()
      .post('/api/v1/tasks')
      .set(manager)
      .send({
        title: 'Segíts a másik projekten',
        projectId: other.id,
        assigneeIds: [workerEmployeeId],
      })
      .expect(201);
    const ownTask = await http()
      .post('/api/v1/tasks')
      .set(worker)
      .send({ title: 'Szerszámot vinni', projectId: mine.id, dueDate: '2020-01-01' })
      .expect(201);
    await http()
      .post('/api/v1/tasks')
      .set(worker)
      .send({ title: 'Nem saját', projectId: other.id })
      .expect(404);

    const tasks = await http().get('/api/v1/tasks').set(worker).expect(200);
    const ids = tasks.body.data.map((x: { id: string }) => x.id);
    expect(ids).toContain(ownTask.body.data.id);
    expect(ids).toContain(assignedTask.body.data.id);
    expect(ids).not.toContain(otherTask.body.data.id);
    await http().get(`/api/v1/tasks/${otherTask.body.data.id}`).set(worker).expect(404);

    const done = await http()
      .patch(`/api/v1/tasks/${ownTask.body.data.id}`)
      .set(worker)
      .send({ version: ownTask.body.data.version, status: 'completed' })
      .expect(200);
    expect(done.body.data.completedAt).not.toBeNull();

    const dashboard = (await http().get('/api/v1/dashboard').set(worker).expect(200)).body.data;
    expect(dashboard.projects.byCategory).toEqual([{ category: 'lead', count: 2 }]);
    expect(dashboard.tasks.mine.map((x: { id: string }) => x.id)).toEqual([
      assignedTask.body.data.id,
    ]);
    // Company-wide money and sales figures stay hidden from a worker.
    expect(dashboard.finance).toBeNull();
    expect(dashboard.quotations).toBeNull();
  });

  it('keeps a task phase inside its project', async () => {
    const customerId = await customer();
    const a = await project(customerId, 'A');
    const b = await project(customerId, 'B');
    const phase = await http()
      .post(`/api/v1/projects/${a.id}/phases`)
      .set(manager)
      .send({ name: 'Bontás' })
      .expect(201);
    await http()
      .post('/api/v1/tasks')
      .set(manager)
      .send({ title: 'x', projectId: b.id, phaseId: phase.body.data.id })
      .expect(400);
    const task = await http()
      .post('/api/v1/tasks')
      .set(manager)
      .send({
        title: 'Bontási hulladék elszállítása',
        projectId: a.id,
        phaseId: phase.body.data.id,
      })
      .expect(201);
    // Deleting the phase keeps the task on the project.
    await http()
      .delete(`/api/v1/projects/${a.id}/phases/${phase.body.data.id}`)
      .set(manager)
      .expect(204);
    const after = (await http().get(`/api/v1/tasks/${task.body.data.id}`).set(manager)).body.data;
    expect(after).toMatchObject({ project: { id: a.id }, phase: null });
  });
});
