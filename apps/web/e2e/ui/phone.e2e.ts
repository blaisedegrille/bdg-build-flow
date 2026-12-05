import { expect, test } from '@playwright/test';
import { mockApi } from '../support/mock-api';

/** Screens field staff use on a phone must fit the width (tab strips scroll by design). */
const PAGES = [
  '/dashboard',
  '/projects',
  '/projects/p1',
  '/tasks',
  '/calendar',
  '/documents',
  '/invoices',
  '/expenses',
  '/customers',
  '/materials',
  '/sync',
];

for (const path of PAGES) {
  test(`${path} fits a phone screen`, async ({ page }) => {
    await mockApi(page);
    await page.goto(path);
    await expect(page.locator('main').first()).toBeVisible();
    await page.waitForLoadState('networkidle');

    const overflowing = await page.evaluate(() => {
      const width = window.innerWidth;
      return (
        [...document.querySelectorAll('main *')]
          // Tab strips scroll; inactive tab panels wait off-screen.
          .filter(
            (el) =>
              !el.closest(
                '.mat-mdc-tab-header, .mat-mdc-tab-nav-bar, .mat-tab-body-content-left, .mat-tab-body-content-right',
              ),
          )
          .filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && r.right > width + 1;
          })
          .slice(0, 5)
          .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`)
      );
    });
    expect(overflowing).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      await page.evaluate(() => window.innerWidth),
    );
  });
}
