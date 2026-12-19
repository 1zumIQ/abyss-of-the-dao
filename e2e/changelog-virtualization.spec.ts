import { expect, test } from '@playwright/test';

import { startStaticReactSpa, type StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';

let fixture: StaticReactSpa;
test.use({ isMobile: false, hasTouch: false, viewport: { width: 1000, height: 700 } });
test.beforeAll(async () => {
  fixture = await startStaticReactSpa({
    directory: new URL('../apps/wiki/tooling/testing/browser-fixtures/changelog-virtualization/', import.meta.url),
    conditions: ['cloudflare', 'style'],
  });
});
test.afterAll(async () => { await fixture?.close(); });

for (const kind of ['added', 'updated']) {
  test(`compiled changelog ${kind} characters update while scrolling`, async ({ page }) => {
    await page.goto(`${fixture.origin}?kind=${kind}`);
    const names = page.getByRole('link', { name: /^Character \d+$/ })
      .filter({ hasText: /^Character \d+$/ });
    await expect(names.first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(700);
    const firstName = await names.first().textContent();

    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));

    await expect.poll(() => names.evaluateAll((elements) => elements
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        return rect.bottom > 0 && rect.top < window.innerHeight;
      })
      .map((element) => element.textContent?.trim() ?? ''))).not.toEqual([]);
    await expect(page.getByText(firstName!, { exact: true })).toHaveCount(0);
    expect(await names.count()).toBeLessThan(140);
  });
}

for (const width of [850, 390]) {
  test(`mixed changelog keeps cards visible across versions at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 650 });
    await page.goto(`${fixture.origin}?kind=mixed`);
    const last = page.getByText('Character 140', { exact: true });
    await expect(page.getByText('Character 1', { exact: true })).toBeInViewport();
    await expect(last).toHaveCount(0);

    const names = page.getByRole('link', { name: /^Character \d+$/ });
    for (let step = 0; step < 80; step++) {
      const moved = await page.evaluate(() => {
        const before = window.scrollY;
        window.scrollBy({ top: 540, behavior: 'instant' });
        return window.scrollY > before;
      });
      await expect.poll(() => names.evaluateAll((links) => links.some((link) => {
        const rect = link.getBoundingClientRect();
        return rect.bottom > 0 && rect.top < innerHeight;
      }))).toBe(true);
      if (!moved) break;
    }
    await expect(last).toBeInViewport();
    await expect(page.getByText('Character 1', { exact: true })).toHaveCount(0);
  });
}

test('version links and direct fragments bring distant rows into view', async ({ page }) => {
  await page.goto(`${fixture.origin}?kind=mixed#version-v51`);
  await expect(page.getByText('Character 81', { exact: true })).toBeInViewport();
  await page.getByRole('link', { name: '5.2' }).click();
  await expect(page.getByText('Character 41', { exact: true })).toBeInViewport();
  await page.goBack();
  await expect(page.getByText('Character 81', { exact: true })).toBeInViewport();
});

test('reflow keeps the current character visible after a column change', async ({ page }) => {
  await page.goto(`${fixture.origin}?kind=mixed#version-v51`);
  await expect(page.getByText('Character 81', { exact: true })).toBeInViewport();
  await page.evaluate(() => window.scrollBy({ top: 800, behavior: 'instant' }));
  const current = await page.getByRole('link', { name: /^Character \d+$/ }).evaluateAll((links) =>
    links.find((link) => link.textContent && link.getBoundingClientRect().top >= 0)?.textContent);
  expect(current).toBeTruthy();
  await page.setViewportSize({ width: 390, height: 700 });
  await expect(page.getByText(current!, { exact: true })).toBeInViewport();
});
