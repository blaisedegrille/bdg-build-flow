import { HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import type { DataSource } from 'typeorm';
import { APP_VERSION } from '../app-version.js';
import { HealthController } from './health.controller.js';

function setup(query: () => Promise<unknown>) {
  const status = vi.fn();
  const dataSource = { query: vi.fn(query) } as unknown as DataSource;
  const res = { status } as unknown as Response;
  return { controller: new HealthController(dataSource), res, status };
}

describe('HealthController', () => {
  it('reports ok when the database answers', async () => {
    const { controller, res, status } = setup(() => Promise.resolve([{ '?column?': 1 }]));
    await expect(controller.check(res)).resolves.toEqual({
      status: 'ok',
      version: APP_VERSION,
      checks: { database: 'up' },
    });
    expect(status).not.toHaveBeenCalled();
  });

  it('reports degraded with 503 when the database fails', async () => {
    const { controller, res, status } = setup(() =>
      Promise.reject(new Error('connection refused')),
    );
    await expect(controller.check(res)).resolves.toMatchObject({
      status: 'degraded',
      checks: { database: 'down' },
    });
    expect(status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
  });
});
