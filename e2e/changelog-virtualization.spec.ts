import { expect, test } from '@playwright/test';

import { startStaticReactSpa, type StaticReactSpa } from '../apps/workshop/tooling/browser-fixtures/navigation/static-react-spa';

let fixture: StaticReactSpa;
test.use({ isMobile: false, hasTouch: false, viewport: { width: 1000, height: 700 } });
test.beforeAll(async () => {
  fixture = await startStaticReactSpa({
    directory: new URL('../apps/wiki/tooling/browser-fixtures/changelog-virtualization/', import.meta.url),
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
