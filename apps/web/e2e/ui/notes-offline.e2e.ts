import { type Page, expect, test } from '@playwright/test';
import { type MockApi, mockApi } from '../support/mock-api';

const notePosts = (api: MockApi) =>
  api.calls.filter((r) => r.method() === 'POST' && r.url().endsWith('/projects/p1/notes'));

/** Router navigation without a page load (the Angular router follows popstate). */
async function navigateInApp(page: Page, url: string): Promise<void> {
  await page.evaluate((target) => {
    history.pushState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, url);
}

const NOTE = 'Holnap 7-kor kezdünk, a kulcs a szomszédnál.';

test('adds a project note without reloading the page', async ({ page }) => {
  const api = await mockApi(page, {
    url: '/api/v1/projects/p1/notes',
    method: 'POST',
    status: 201,
    body: { data: { id: 'n9' } },
  });
  await page.goto('/projects/p1?tab=notes');
  await page.evaluate(() => ((window as unknown as { marker: number }).marker = 1));

  await page.getByLabel('Új jegyzet').fill(NOTE);
  await page.getByRole('button', { name: 'Hozzáadás' }).click();

  await expect.poll(() => notePosts(api).length).toBe(1);
  const post = notePosts(api)[0]!;
  expect(post.postDataJSON()).toMatchObject({ body: NOTE });
  expect(post.postDataJSON().clientRef).toMatch(/^[0-9a-f-]{36}$/);
  // A native form submit would have reloaded the page and dropped the marker.
  expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1);
});

test('keeps a note written offline and sends it when back online', async ({ page, context }) => {
  const api = await mockApi(page, {
    url: '/api/v1/projects/p1/notes',
    method: 'POST',
    status: 201,
    body: { data: { id: 'n9' } },
  });
  // The dev server has no service worker: load the sync screen's code while online.
  await page.goto('/sync');
  await expect(page.getByText('Minden el van küldve.')).toBeVisible();
  await navigateInApp(page, '/projects/p1?tab=notes');
  await expect(page.getByLabel('Új jegyzet')).toBeVisible();

  await context.setOffline(true);
  await page.getByLabel('Új jegyzet').fill(NOTE);
  await page.getByRole('button', { name: 'Hozzáadás' }).click();

  await expect(page.getByText('Küldésre vár', { exact: false }).first()).toBeVisible();
  const status = page.locator('bf-sync-status a');
  await expect(status).toContainText('Offline');
  await expect(status).toContainText('1');

  await page.evaluate(() => {
    // Client-side navigation: a full page load would need the network.
    document.querySelector<HTMLAnchorElement>('bf-sync-status a')!.click();
  });
  await expect(page).toHaveURL(/\/sync$/);
  await expect(page.getByText(`Jegyzet: ${NOTE}`)).toBeVisible();
  expect(notePosts(api)).toHaveLength(0);

  await context.setOffline(false);
  await expect(page.getByText('Minden el van küldve.')).toBeVisible();
  const posts = notePosts(api);
  expect(posts).toHaveLength(1);
  expect(posts[0]!.postDataJSON()).toMatchObject({ body: NOTE });
  await expect(status).toBeHidden();
});
