import { expect, test } from '@playwright/test';
import { startStaticReactSpa, type StaticReactSpa } from '../apps/workshop/tooling/browser-fixtures/navigation/static-react-spa';
import { readTextContrast } from './fixtures/text-contrast';

let fixture: StaticReactSpa;
test.use({ isMobile: false, hasTouch: false });
test.beforeAll(async () => {
  fixture = await startStaticReactSpa({
    directory: new URL('../apps/workshop/tooling/browser-fixtures/local-preview-inspector/', import.meta.url),
    conditions: ['cloudflare', 'style'],
    stylesheet: new URL('../apps/workshop/src/app/globals.css', import.meta.url),
  });
});
test.afterAll(async () => { await fixture?.close(); });

test('secondary text stays readable on Workshop surfaces in both themes', async ({ page }) => {
  await page.goto(fixture.origin);
  for (const theme of ['dark', 'light']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    for (const surface of ['bg', 'panel', 'panel-soft', 'panel-raised', 'panel-hover']) {
      const sample = await readTextContrast(page.getByRole('group', { name: 'Supporting text surfaces' }).getByText(`Supporting hint ${surface}`, { exact: true }));
      expect.soft(sample.ratio, `${theme} ${surface}: ${sample.color} on ${sample.backgroundColor}`).toBeGreaterThanOrEqual(4.5);
    }
  }
});

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test(`expanded inspector content and pagination remain reachable at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(fixture.origin);
    const inspector = page.getByRole('region', { name: '滚动测试包', exact: true });
    await inspector.getByRole('button', { name: "View content changes" }).first().click();
    await expect(inspector.getByRole('heading', { name: "Content", exact: true })).toBeVisible();

    const bounds = await inspector.boundingBox();
    if (!bounds) throw new Error('Inspector is unavailable');
    // Scroll over the inspector's outer edge, avoiding the text preview's own scrollbar.
    await page.mouse.move(bounds.x + bounds.width - 4, Math.min(bounds.y + 80, viewport.height - 20));
    await page.mouse.wheel(0, 2400);
    const nextPage = inspector.getByRole('button', { name: "Next page", exact: true });
    await expect(nextPage).toBeInViewport();
    if (viewport.width < 1024) {
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    } else {
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
    }

    await nextPage.click();
    await expect(inspector.getByRole('button', { name: "Previous page", exact: true })).toBeEnabled();
  });
}
