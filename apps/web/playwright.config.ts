import { defineConfig, devices } from '@playwright/test';

/**
 * Browser end-to-end tests.
 *
 * - `ui` and `phone`: the real Angular app (ng serve) against a scripted API
 *   (e2e/fixtures/api.json): no database needed, so they run anywhere.
 * - `stack`: a real installation (E2E_BASE_URL, E2E_EMAIL, E2E_PASSWORD), e.g. the
 *   Docker stack on http://127.0.0.1:8180. Skipped when those are not set.
 *
 * Browser: Playwright's Chromium (`pnpm --filter @buildflow/web exec playwright install
 * chromium`), or an installed Chrome with E2E_BROWSER_CHANNEL=chrome.
 */
const port = Number(process.env['E2E_WEB_PORT'] ?? 4310);
const channel = process.env['E2E_BROWSER_CHANNEL'] || undefined;
const stackUrl = process.env['E2E_BASE_URL'];

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  // ng serve compiles lazy chunks on first request; more workers mostly wait for it.
  workers: process.env['CI'] ? 2 : 4,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    locale: 'hu-HU',
    timezoneId: 'Europe/Budapest',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'ui',
      testDir: './e2e/ui',
      testIgnore: '**/phone.e2e.ts',
      use: { ...devices['Desktop Chrome'], channel, baseURL: `http://localhost:${port}` },
    },
    {
      name: 'phone',
      testDir: './e2e/ui',
      testMatch: '**/phone.e2e.ts',
      use: { ...devices['Pixel 7'], channel, baseURL: `http://localhost:${port}` },
    },
    {
      name: 'stack',
      testDir: './e2e/stack',
      use: { ...devices['Desktop Chrome'], channel, baseURL: stackUrl, acceptDownloads: true },
    },
  ],
  webServer: {
    command: `npx ng serve --port ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env['CI'],
    timeout: 180_000,
  },
});
