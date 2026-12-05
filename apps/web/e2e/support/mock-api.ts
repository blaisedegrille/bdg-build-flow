import { type Page, type Request, type Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** One scripted answer: the first whose `url` is part of the request URL (and method) wins. */
export interface MockResponse {
  url: string;
  method?: string;
  status?: number;
  body?: unknown;
  /** Raw bytes instead of JSON, e.g. a PDF. */
  raw?: { contentType: string; data: Buffer | string };
}

const fixtures: MockResponse[] = JSON.parse(
  // Playwright loads the tests as CommonJS here (the web app's package is not "type": "module").
  readFileSync(join(__dirname, '../fixtures/api.json'), 'utf8'),
);

export interface MockApi {
  /** Requests answered so far, in order. */
  readonly calls: Request[];
  /** API requests that matched nothing (answered 404): a test that sees one is incomplete. */
  readonly unmatched: string[];
  /** Adds answers in front of the fixtures (they win). */
  use(...responses: MockResponse[]): void;
}

/**
 * Answers every /api/v1 request from the fixtures. The default fixtures sign in an owner
 * (all permissions) through /auth/refresh, so pages open signed in.
 */
export async function mockApi(page: Page, ...overrides: MockResponse[]): Promise<MockApi> {
  const extra: MockResponse[] = [...overrides];
  const calls: Request[] = [];
  const unmatched: string[] = [];
  page.on('pageerror', (error) => console.log(`[page error] ${error.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log(`[console] ${msg.text()}`);
  });
  await page.route('**/api/v1/**', async (route: Route) => {
    const request = route.request();
    calls.push(request);
    const url = request.url();
    // Like the real API (MAX_PAGE_SIZE): a page larger than 100 is a 400, not an empty list.
    const pageSize = Number(new URL(url).searchParams.get('pageSize') ?? 0);
    if (pageSize > 100) {
      unmatched.push(`${request.method()} ${url} (pageSize above 100)`);
      await route.fulfill({
        status: 400,
        contentType: 'application/problem+json',
        body: JSON.stringify({ title: 'Validation failed', status: 400 }),
      });
      return;
    }
    const mock = [...extra, ...fixtures].find(
      (m) => url.includes(m.url) && (!m.method || m.method === request.method()),
    );
    if (!mock) {
      unmatched.push(`${request.method()} ${url}`);
      await route.fulfill({
        status: 404,
        contentType: 'application/problem+json',
        body: JSON.stringify({ title: 'Not mocked', status: 404 }),
      });
      return;
    }
    if (mock.raw) {
      await route.fulfill({
        status: mock.status ?? 200,
        contentType: mock.raw.contentType,
        body: mock.raw.data,
      });
      return;
    }
    await route.fulfill({
      status: mock.status ?? 200,
      contentType: (mock.status ?? 200) >= 400 ? 'application/problem+json' : 'application/json',
      body: mock.body === undefined ? '' : JSON.stringify(mock.body),
    });
  });
  return { calls, unmatched, use: (...r) => extra.unshift(...r) };
}

/** The signed-in session the fixtures use, for a scripted /auth/login answer. */
export function sessionFixture(): unknown {
  return fixtures.find((m) => m.url === '/api/v1/auth/refresh')!.body;
}
