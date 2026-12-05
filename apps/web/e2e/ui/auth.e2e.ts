import { expect, test } from '@playwright/test';
import { mockApi, sessionFixture } from '../support/mock-api';

const signedOut = {
  url: '/api/v1/auth/refresh',
  status: 401,
  body: { title: 'Unauthorized', status: 401 },
};

test('signs in and lands on the dashboard', async ({ page }) => {
  const api = await mockApi(page, signedOut, {
    url: '/api/v1/auth/login',
    method: 'POST',
    body: sessionFixture(),
  });
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login/);

  await page.getByLabel('E-mail').fill('kovacs.anna@pelda.hu');
  await page.locator('input[autocomplete=current-password]').fill('egy hosszú jelszó');
  await page.getByRole('button', { name: 'Bejelentkezés' }).click();

  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByRole('heading', { name: 'Üdv, Anna!' })).toBeVisible();
  const login = api.calls.find((r) => r.url().endsWith('/auth/login'));
  expect(login?.postDataJSON()).toEqual({
    email: 'kovacs.anna@pelda.hu',
    password: 'egy hosszú jelszó',
  });
});

test('shows a wrong password without leaving the form', async ({ page }) => {
  await mockApi(page, signedOut, {
    url: '/api/v1/auth/login',
    method: 'POST',
    status: 401,
    body: { title: 'Invalid credentials', status: 401 },
  });
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('kovacs.anna@pelda.hu');
  await page.locator('input[autocomplete=current-password]').fill('rossz jelszó');
  await page.getByRole('button', { name: 'Bejelentkezés' }).click();

  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});
