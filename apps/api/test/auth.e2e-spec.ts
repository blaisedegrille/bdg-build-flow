import { PERMISSION_KEYS, PROBLEM_TYPES, SYSTEM_ROLE_KEYS } from '@buildflow/contracts';
import request from 'supertest';
import {
  createUser,
  csrf,
  refreshCookieOf,
  resetIdentity,
  signIn,
  TEST_PASSWORD,
} from './support/identity.js';
import { createTestApp, first, type TestApp } from './support/test-app.js';

describe('authentication (e2e)', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp({ THROTTLE_LIMIT: '1000' });
  });
  afterAll(async () => {
    await t?.close();
  });
  beforeEach(async () => {
    await resetIdentity(t.db);
  });

  it('syncs the permission registry and system roles at startup', async () => {
    const { count } = first(
      await t.db.query<{ count: string }[]>('SELECT count(*) FROM permissions'),
    );
    expect(Number(count)).toBe(PERMISSION_KEYS.length);
    const roles = await t.db.query<{ key: string; n: string }[]>(
      `SELECT r.key, count(rp.*) AS n FROM roles r LEFT JOIN role_permissions rp ON rp.role_id = r.id
        WHERE r.is_system GROUP BY r.key`,
    );
    expect(roles.map((r) => r.key).sort()).toEqual([...SYSTEM_ROLE_KEYS].sort());
    expect(Number(roles.find((r) => r.key === 'owner')!.n)).toBe(PERMISSION_KEYS.length);
  });

  it('signs in, sets a hardened refresh cookie and returns the user with permissions', async () => {
    await createUser(t.db, { email: 'Anna@Pelda.hu', roles: ['worker'] });
    const res = await http()
      .post('/api/v1/auth/login')
      .send({ email: 'anna@pelda.hu', password: TEST_PASSWORD })
      .expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.data.user).toMatchObject({ email: 'Anna@Pelda.hu', roles: ['worker'] });
    expect(res.body.data.user.permissions['projects.read']).toBe('assigned');
    expect(res.body.data.user.permissions['finance.read']).toBeUndefined();
    const cookie = ([] as string[])
      .concat(res.headers['set-cookie'] ?? [])
      .find((c) => c.startsWith('bf_refresh='))!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);

    const me = await http()
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${res.body.data.accessToken}`)
      .expect(200);
    expect(me.body.data.email).toBe('Anna@Pelda.hu');
  });

  it('gives the same answer for unknown users, wrong passwords and users without a password', async () => {
    await createUser(t.db, { email: 'a@pelda.hu', roles: ['viewer'] });
    await createUser(t.db, { email: 'invited@pelda.hu', roles: ['viewer'], password: null });
    const attempts = [
      { email: 'nobody@pelda.hu', password: TEST_PASSWORD },
      { email: 'a@pelda.hu', password: 'wrong password!!' },
      { email: 'invited@pelda.hu', password: TEST_PASSWORD },
    ];
    const details = [];
    for (const body of attempts) {
      const res = await http().post('/api/v1/auth/login').send(body).expect(401);
      details.push(res.body.detail);
    }
    expect(new Set(details).size).toBe(1);
  });

  it('locks the account after five failed attempts', async () => {
    await createUser(t.db, { email: 'a@pelda.hu', roles: ['viewer'] });
    for (let i = 0; i < 5; i++) {
      await http()
        .post('/api/v1/auth/login')
        .send({ email: 'a@pelda.hu', password: 'wrong password!!' })
        .expect(401);
    }
    await http()
      .post('/api/v1/auth/login')
      .send({ email: 'a@pelda.hu', password: TEST_PASSWORD })
      .expect(401);
    const { locked_until } = first(
      await t.db.query<{ locked_until: Date | null }[]>(
        "SELECT locked_until FROM users WHERE email = 'a@pelda.hu'",
      ),
    );
    expect(locked_until!.getTime()).toBeGreaterThan(Date.now());
  });

  it('rejects requests without a valid token', async () => {
    await http().get('/api/v1/auth/me').expect(401);
    const res = await http()
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer not.a.jwt')
      .expect(401);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
  });

  it('rotates refresh tokens and requires the CSRF header', async () => {
    await createUser(t.db, { email: 'a@pelda.hu', roles: ['viewer'] });
    const s = await signIn(t.app, 'a@pelda.hu');
    await http().post('/api/v1/auth/refresh').set('Cookie', s.cookie).expect(403);

    const res = await http()
      .post('/api/v1/auth/refresh')
      .set('Cookie', s.cookie)
      .set(csrf)
      .expect(200);
    const next = refreshCookieOf(res);
    expect(next).not.toBe(s.cookie);
    await http()
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${res.body.data.accessToken}`)
      .expect(200);

    // A second tab refreshing with the old cookie at the same moment still succeeds.
    await http().post('/api/v1/auth/refresh').set('Cookie', s.cookie).set(csrf).expect(200);
  });

  it('revokes the whole session when an old refresh token is replayed after the grace period', async () => {
    await createUser(t.db, { email: 'a@pelda.hu', roles: ['viewer'] });
    const s = await signIn(t.app, 'a@pelda.hu');
    const res = await http()
      .post('/api/v1/auth/refresh')
      .set('Cookie', s.cookie)
      .set(csrf)
      .expect(200);
    await t.db.query(
      "UPDATE user_sessions SET rotated_at = now() - interval '1 minute' WHERE rotated_at IS NOT NULL",
    );

    await http().post('/api/v1/auth/refresh').set('Cookie', s.cookie).set(csrf).expect(401);
    // The thief's replay also ends the legitimate holder's session.
    await http()
      .post('/api/v1/auth/refresh')
      .set('Cookie', refreshCookieOf(res))
      .set(csrf)
      .expect(401);
    await http()
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${res.body.data.accessToken}`)
      .expect(401);
    const reasons = await t.db.query<{ revoke_reason: string }[]>(
      'SELECT DISTINCT revoke_reason FROM user_sessions',
    );
    expect(reasons).toEqual([{ revoke_reason: 'reuse_detected' }]);
  });

  it('logs out: the access token stops working at once', async () => {
    await createUser(t.db, { email: 'a@pelda.hu', roles: ['viewer'] });
    const s = await signIn(t.app, 'a@pelda.hu');
    await http().post('/api/v1/auth/logout').set('Cookie', s.cookie).set(csrf).expect(204);
    await http().get('/api/v1/auth/me').set('Authorization', `Bearer ${s.token}`).expect(401);
    await http().post('/api/v1/auth/refresh').set('Cookie', s.cookie).set(csrf).expect(401);
  });

  it('logs out everywhere', async () => {
    await createUser(t.db, { email: 'a@pelda.hu', roles: ['viewer'] });
    const phone = await signIn(t.app, 'a@pelda.hu');
    const laptop = await signIn(t.app, 'a@pelda.hu');
    await http()
      .post('/api/v1/auth/logout-all')
      .set('Authorization', `Bearer ${laptop.token}`)
      .expect(204);
    await http().get('/api/v1/auth/me').set('Authorization', `Bearer ${phone.token}`).expect(401);
    await http().get('/api/v1/auth/me').set('Authorization', `Bearer ${laptop.token}`).expect(401);
  });

  it('changes the password, keeping this session and ending the others', async () => {
    await createUser(t.db, { email: 'a@pelda.hu', roles: ['viewer'] });
    const other = await signIn(t.app, 'a@pelda.hu');
    const s = await signIn(t.app, 'a@pelda.hu');
    const auth = { Authorization: `Bearer ${s.token}` };

    const weak = await http()
      .post('/api/v1/auth/password/change')
      .set(auth)
      .send({ currentPassword: TEST_PASSWORD, newPassword: 'short' })
      .expect(400);
    expect(weak.body.type).toBe(PROBLEM_TYPES.validation);
    await http()
      .post('/api/v1/auth/password/change')
      .set(auth)
      .send({ currentPassword: 'not my password', newPassword: 'egy másik hosszú jelszó' })
      .expect(400);

    await http()
      .post('/api/v1/auth/password/change')
      .set(auth)
      .send({ currentPassword: TEST_PASSWORD, newPassword: 'egy másik hosszú jelszó' })
      .expect(204);
    await http().get('/api/v1/auth/me').set(auth).expect(200);
    await http().get('/api/v1/auth/me').set('Authorization', `Bearer ${other.token}`).expect(401);
    await signIn(t.app, 'a@pelda.hu', 'egy másik hosszú jelszó');
  });

  it('cuts off a deactivated user immediately', async () => {
    const id = await createUser(t.db, { email: 'a@pelda.hu', roles: ['viewer'] });
    const s = await signIn(t.app, 'a@pelda.hu');
    await t.db.query('UPDATE users SET is_active = false WHERE id = $1', [id]);
    await http().get('/api/v1/auth/me').set('Authorization', `Bearer ${s.token}`).expect(401);
    await http().post('/api/v1/auth/refresh').set('Cookie', s.cookie).set(csrf).expect(401);
  });
});
