import { expect, test } from '@playwright/test';
import { mockApi } from '../support/mock-api';

test('the project task tab lists the project tasks', async ({ page }) => {
  const api = await mockApi(page);
  await page.goto('/projects/p1');
  await page.getByRole('tab', { name: 'Feladatok' }).click();
  await expect(page.getByText('Csempe megrendelése')).toBeVisible();
  await expect(page.getByText('Nincs feladat a projekten.')).toHaveCount(0);
  expect(api.unmatched).toEqual([]);
});
