import { type Download, type Page, expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

/**
 * Against a real installation, e.g.:
 *   E2E_BASE_URL=http://127.0.0.1:8180 E2E_EMAIL=… E2E_PASSWORD=… pnpm test:browser --project=stack
 * Read-only: signs in, opens pages and downloads PDFs; changes no data.
 */
const email = process.env['E2E_EMAIL'];
const password = process.env['E2E_PASSWORD'];
test.skip(
  !process.env['E2E_BASE_URL'] || !email || !password,
  'Set E2E_BASE_URL, E2E_EMAIL and E2E_PASSWORD to test a running installation.',
);

async function signIn(page: Page): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(email!);
  await page.locator('input[autocomplete=current-password]').fill(password!);
  await page.getByRole('button', { name: 'Bejelentkezés' }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

async function expectPdf(download: Download): Promise<void> {
  const bytes = await readFile((await download.path())!);
  expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect(bytes.length).toBeGreaterThan(1000);
}

/** Opens the first row of a list; skips the test when the list is empty. */
async function openFirst(page: Page, path: string): Promise<void> {
  await page.goto(path);
  const row = page.locator('tr.mat-mdc-row.clickable, tr.mat-mdc-row a').first();
  const empty = page.getByText(/^Nincs/).first();
  await expect(row.or(empty)).toBeVisible();
  test.skip(!(await row.isVisible()), `Nothing to open at ${path}.`);
  await row.click();
}

test('the API is healthy', async ({ request }) => {
  const res = await request.get('/api/v1/health');
  expect(res.ok()).toBe(true);
  expect((await res.json()).checks.database).toBe('up');
});

test('signs in and shows the dashboard', async ({ page }) => {
  await signIn(page);
  await expect(page.locator('bf-dashboard-page, main').first()).toBeVisible();
});

test('renders a quotation PDF', async ({ page }) => {
  await signIn(page);
  await openFirst(page, '/quotations');
  const download = page.waitForEvent('download', { timeout: 60_000 });
  await page
    .getByRole('button', { name: /Előnézet|PDF/ })
    .first()
    .click();
  await expectPdf(await download);
});

test('renders a cost estimate PDF', async ({ page }) => {
  await signIn(page);
  await openFirst(page, '/estimates');
  await page.getByRole('button', { name: 'Letöltés' }).click();
  const download = page.waitForEvent('download', { timeout: 60_000 });
  await page.getByRole('menuitem', { name: /PDF az ügyfélnek/ }).click();
  await expectPdf(await download);
});
