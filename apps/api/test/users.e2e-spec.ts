import { PROBLEM_TYPES } from '@buildflow/contracts';
import request from 'supertest';
import { createUser, resetIdentity, signIn } from './support/identity.js';
import { createTestApp, type TestApp } from './support/test-app.js';

describe('users, roles and employees (e2e)', () => {
  let t: TestApp;
  let ownerAuth: { Authorization: string };
  let ownerId: string;
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp({ THROTTLE_LIMIT: '1000' });
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await resetIdentity(t.db);
    ownerId = await createUser(t.db, {
      email: 'owner@pelda.hu',
      roles: ['owner'],
      fullName: 'Tulaj Teréz',
    });
    ownerAuth = { Authorization: `Bearer ${(await signIn(t.app, 'owner@pelda.hu')).token}` };
  });

  it('invites a user who sets a password from the link and signs in', async () => {
    const res = await http()
      .post('/api/v1/users')
      .set(ownerAuth)
      .send({ email: 'uj@pelda.hu', fullName: 'Új Ember', roleKeys: ['worker'] })
      .expect(201);
    const { user, passwordLink } = res.body.data;
    expect(user).toMatchObject({
      email: 'uj@pelda.hu',
      hasPassword: false,
      roles: [{ key: 'worker', name: 'Munkatárs' }],
    });
    expect(passwordLink.path).toMatch(/^\/auth\/set-password\?token=/);

    await http()
      .post('/api/v1/auth/password/reset')
      .send({ token: passwordLink.token, newPassword: 'zöld kert a dombon' })
      .expect(204);
    await http()
      .post('/api/v1/auth/password/reset')
      .send({ token: passwordLink.token, newPassword: 'zöld kert a dombon' })
      .expect(400);
    await signIn(t.app, 'uj@pelda.hu', 'zöld kert a dombon');
  });

  it('rejects duplicate e-mails case-insensitively and unknown roles', async () => {
    const dup = await http()
      .post('/api/v1/users')
      .set(ownerAuth)
      .send({ email: 'OWNER@pelda.hu', fullName: 'Más', roleKeys: ['viewer'] })
      .expect(409);
    expect(dup.body.errors[0].field).toBe('email');
    await http()
      .post('/api/v1/users')
      .set(ownerAuth)
      .send({ email: 'x@pelda.hu', fullName: 'X', roleKeys: ['wizard'] })
      .expect(400);
  });

  it('forbids users without permission', async () => {
    await createUser(t.db, { email: 'worker@pelda.hu', roles: ['worker'] });
    const worker = await signIn(t.app, 'worker@pelda.hu');
    const res = await http()
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${worker.token}`)
      .expect(403);
    expect(res.headers['content-type']).toMatch(/problem\+json/);
  });

  it('keeps the owner role in owners’ hands and protects the last owner', async () => {
    await createUser(t.db, { email: 'admin@pelda.hu', roles: ['admin'] });
    const admin = { Authorization: `Bearer ${(await signIn(t.app, 'admin@pelda.hu')).token}` };
    const escalate = await http()
      .post('/api/v1/users')
      .set(admin)
      .send({ email: 'x@pelda.hu', fullName: 'X', roleKeys: ['owner'] })
      .expect(422);
    expect(escalate.body.type).toBe(PROBLEM_TYPES.businessRule);

    const me = await http().get(`/api/v1/users/${ownerId}`).set(ownerAuth).expect(200);
    await http()
      .patch(`/api/v1/users/${ownerId}`)
      .set(ownerAuth)
      .send({ version: me.body.data.version, roleKeys: ['admin'] })
      .expect(422);
  });

  it('detects stale updates and ends sessions of deactivated users', async () => {
    const id = await createUser(t.db, { email: 'v@pelda.hu', roles: ['viewer'] });
    const viewer = await signIn(t.app, 'v@pelda.hu');
    const first = await http()
      .patch(`/api/v1/users/${id}`)
      .set(ownerAuth)
      .send({ version: 1, fullName: 'Új Név' })
      .expect(200);
    expect(first.body.data.version).toBe(2);
    const stale = await http()
      .patch(`/api/v1/users/${id}`)
      .set(ownerAuth)
      .send({ version: 1, isActive: false })
      .expect(409);
    expect(stale.body.type).toBe(PROBLEM_TYPES.staleVersion);
    await http()
      .patch(`/api/v1/users/${id}`)
      .set(ownerAuth)
      .send({ version: 2, isActive: false })
      .expect(200);
    await http().get('/api/v1/auth/me').set('Authorization', `Bearer ${viewer.token}`).expect(401);
  });

  it('lists roles with their permissions', async () => {
    const res = await http().get('/api/v1/roles').set(ownerAuth).expect(200);
    const worker = res.body.data.find((r: { key: string }) => r.key === 'worker');
    expect(worker.isSystem).toBe(true);
    expect(worker.permissions).toContainEqual({ key: 'work-reports.create', scope: 'own' });
  });

  it('manages employees and links one to a user', async () => {
    const created = await http()
      .post('/api/v1/employees')
      .set(ownerAuth)
      .send({ fullName: 'Kőműves Kelemen', trade: 'kőműves', hiredOn: '2024-03-01' })
      .expect(201);
    const employee = created.body.data;
    expect(employee).toMatchObject({
      employmentType: 'employee',
      isActive: true,
      userId: null,
      version: 1,
    });

    await http()
      .patch(`/api/v1/employees/${employee.id}`)
      .set(ownerAuth)
      .send({ version: 1, leftOn: '2020-01-01' })
      .expect(400);
    await http()
      .patch(`/api/v1/employees/${employee.id}`)
      .set(ownerAuth)
      .send({ version: 1, phone: '+36 30 123 4567' })
      .expect(200);

    const found = await http().get('/api/v1/employees?search=komuves').set(ownerAuth).expect(200);
    expect(found.body.meta.total).toBe(1);

    const user = await http()
      .post('/api/v1/users')
      .set(ownerAuth)
      .send({
        email: 'kelemen@pelda.hu',
        fullName: 'Kőműves Kelemen',
        roleKeys: ['worker'],
        employeeId: employee.id,
      })
      .expect(201);
    expect(user.body.data.user.employeeId).toBe(employee.id);
    await http()
      .post('/api/v1/users')
      .set(ownerAuth)
      .send({
        email: 'masik@pelda.hu',
        fullName: 'Másik',
        roleKeys: ['worker'],
        employeeId: employee.id,
      })
      .expect(409);
    const linked = await http().get(`/api/v1/employees/${employee.id}`).set(ownerAuth).expect(200);
    expect(linked.body.data.userId).toBe(user.body.data.user.id);
  });
});
