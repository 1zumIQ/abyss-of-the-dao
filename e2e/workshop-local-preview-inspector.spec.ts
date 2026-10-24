import { expect, test, type Route } from '@playwright/test';
import { compileWorkshopStyles, startStaticReactSpa, type StaticReactSpa } from '../apps/workshop/tooling/browser-fixtures/navigation/static-react-spa';
import { readTextContrast } from './fixtures/text-contrast';

let fixture: StaticReactSpa;
test.use({ isMobile: false, hasTouch: false });
test.beforeAll(async () => {
  fixture = await startStaticReactSpa({
    directory: new URL('../apps/workshop/tooling/browser-fixtures/local-preview-inspector/', import.meta.url),
    conditions: ['cloudflare', 'style'],
    compiledStyles: await compileWorkshopStyles(new URL('../apps/workshop/src/app/globals.css', import.meta.url)),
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

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`entry expansion accepts consecutive pointer clicks (${reducedMotion})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion });
    await page.goto(fixture.origin);
    const toggle = page.getByRole('button', { name: 'View content changes', exact: true }).first();
    for (const delay of [10, 60]) {
      await toggle.dblclick({ delay });
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByRole('heading', { name: 'Content', exact: true })).toHaveCount(0);
    }
    const neighbor = page.getByRole('button', { name: 'View content changes', exact: true }).nth(1);
    await neighbor.click();
    await expect(neighbor).toHaveAttribute('aria-expanded', 'true');
    const bounds = await toggle.boundingBox();
    if (!bounds) throw new Error('Entry detail toggle is unavailable');
    // Send the next pointer action directly, without waiting for animation actionability.
    await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(neighbor).toHaveAttribute('aria-expanded', 'false');
  });

  test(`entry detail switches keep the latest selection and recover after failure (${reducedMotion})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion });
    const pending: Route[] = [];
    await page.route('**/fixture/entry-detail?*', (route) => { pending.push(route); });
    await page.goto(`${fixture.origin}/?hold-details`);
    const inspector = page.getByRole('region', { name: '滚动测试包', exact: true });
    const first = inspector.getByRole('article').filter({ has: page.getByRole('heading', { name: '条目 1', exact: true, level: 4 }) }).first();
    const second = inspector.getByRole('article').filter({ has: page.getByRole('heading', { name: '条目 2', exact: true, level: 4 }) }).first();
    const firstToggle = first.getByRole('button', { name: 'View content changes', exact: true });
    const secondToggle = second.getByRole('button', { name: 'View content changes', exact: true });

    await firstToggle.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => pending.length).toBe(1);
    await secondToggle.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => pending.length).toBe(2);
    await pending[1]!.fulfill({ status: 200, body: '' });
    await expect(second.getByRole('heading', { name: 'Content', exact: true })).toBeVisible();
    await pending[0]!.fulfill({ status: 200, body: '' });
    await expect(firstToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(secondToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(secondToggle).toBeFocused();
    await expect(inspector.getByRole('heading', { name: 'Content', exact: true })).toHaveCount(1);

    await page.keyboard.press('Enter');
    await expect(secondToggle).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Enter');
    await expect.poll(() => pending.length).toBe(3);
    await pending[2]!.fulfill({ status: 503, body: '' });
    await expect(second.getByRole('alert')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(secondToggle).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Enter');
    await expect.poll(() => pending.length).toBe(4);
    await pending[3]!.fulfill({ status: 200, body: '' });
    await expect(second.getByRole('heading', { name: 'Content', exact: true })).toBeVisible();
    await second.getByRole('button', { name: 'Collapse content changes', exact: true }).click();
    await expect(inspector.getByRole('heading', { name: 'Content', exact: true })).toHaveCount(0);
  });
}
