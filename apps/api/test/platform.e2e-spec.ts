import { PROBLEM_TYPES } from '@buildflow/contracts';
import request from 'supertest';
import { type TestApp, createTestApp } from './support/test-app.js';

describe('Platform behaviour (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ THROTTLE_LIMIT: '1000' });
  });

  afterAll(async () => {
    await t?.close();
  });

  const http = () => request(t.app.getHttpServer());

  it('answers unknown routes with an RFC 9457 problem carrying the request ID', async () => {
    const res = await http()
      .get('/api/v1/does-not-exist?x=1')
      .set('X-Request-Id', 'abcdef0123456789abcdef0123456789')
      .expect(404)
      .expect('Content-Type', /application\/problem\+json/);
    expect(res.body).toEqual({
      type: 'about:blank',
      title: 'Not Found',
      status: 404,
      detail: expect.any(String),
      instance: '/api/v1/does-not-exist',
      traceId: 'abcdef0123456789abcdef0123456789',
    });
    expect(res.headers['x-request-id']).toBe('abcdef0123456789abcdef0123456789');
  });

  it('generates a request ID when none (or an unsafe one) is sent', async () => {
    const res = await http().get('/api/v1/health').set('X-Request-Id', 'bad id!').expect(200);
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('sends security headers and hides the framework', async () => {
    const res = await http().get('/api/v1/health').expect(200);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBeDefined();
  });

  it('serves nothing outside /api/v1', async () => {
    await http().get('/health').expect(404);
  });

  it('publishes the OpenAPI document outside production', async () => {
    const res = await http().get('/api/docs/openapi.json').expect(200);
    expect(res.body.info.title).toBe('BuildFlow API');
    expect(Object.keys(res.body.paths)).toContain('/api/v1/health');
    expect(res.body.paths['/api/v1/health']).toHaveProperty('get');
  });

  it('rate-limits with a 429 problem', async () => {
    const limited = await createTestApp({ THROTTLE_LIMIT: '2' });
    try {
      const server = limited.app.getHttpServer();
      // Guards (and so rate limiting) run only for matched routes: use a real public one.
      await request(server).post('/api/v1/auth/logout').expect(403);
      await request(server).post('/api/v1/auth/logout').expect(403);
      const res = await request(server).post('/api/v1/auth/logout').expect(429);
      expect(res.body.type).toBe(PROBLEM_TYPES.rateLimited);
    } finally {
      await limited.close();
    }
  });
});
