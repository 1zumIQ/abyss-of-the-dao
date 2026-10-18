import { expect, test } from '@playwright/test';

test('window virtualization does not replay the previous route scroll position', async ({ page }) => {
  await page.setViewportSize({ width: 1_280, height: 720 });
  await page.goto('/changelog');
  await expect(page.getByRole('main', { name: '更新日志' })).toBeVisible();

  await page.evaluate(() => {
    window.scrollTo({ top: 3_000, behavior: 'instant' });
  });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1_000);

  const mainNavigation = page.getByRole('navigation', { name: 'Main' });
  await mainNavigation.getByRole('link', { name: '人物列表' }).evaluate((link) => {
    (link as HTMLAnchorElement).click();
  });

  await expect(page).toHaveURL(/\/v53$/u);
  await expect(page).toHaveTitle('《道渊》人物小全');
  await expect(page.getByRole('heading', { name: '《道渊》人物小全' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);

  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});
