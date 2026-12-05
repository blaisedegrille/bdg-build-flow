import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { mockApi } from '../support/mock-api';

const PDF = '%PDF-1.4\n% scripted\n';

test('downloads the PDF of a quotation', async ({ page }) => {
  await mockApi(page, {
    url: '/api/v1/quotations/q1/pdf',
    raw: { contentType: 'application/pdf', data: PDF },
  });
  await page.goto('/quotations/q1');

  const download = page.waitForEvent('download');
  await page
    .getByRole('button', { name: /Előnézet|PDF/ })
    .first()
    .click();
  const file = await download;

  expect(file.suggestedFilename()).toMatch(/\.pdf$/);
  expect((await readFile((await file.path())!)).toString()).toBe(PDF);
});

test('explains when the server cannot render a PDF', async ({ page }) => {
  await mockApi(page, {
    url: '/api/v1/quotations/q1/pdf',
    status: 503,
    body: { title: 'PDF rendering is not available.', status: 503 },
  });
  await page.goto('/quotations/q1');
  await page
    .getByRole('button', { name: /Előnézet|PDF/ })
    .first()
    .click();
  await expect(page.getByRole('alert').or(page.locator('mat-snack-bar-container'))).toBeVisible();
});
