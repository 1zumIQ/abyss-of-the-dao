import { expect, test } from '@playwright/test';
import { readTextContrast } from './fixtures/text-contrast';
import { startStaticReactSpa, type StaticReactSpa } from '../apps/workshop/tooling/browser-fixtures/navigation/static-react-spa';

let fixture: StaticReactSpa;
test.use({ isMobile: false, hasTouch: false });
test.beforeAll(async () => {
  fixture = await startStaticReactSpa({
    directory: new URL('../apps/wiki/tooling/browser-fixtures/fortune-category-contrast/', import.meta.url),
  });
});
test.afterAll(async () => { await fixture?.close(); });

test('compiled fortune rows update while scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.goto(`${fixture.origin}/?large`);
  const fortunes = page.getByRole('region', { name: 'Fortune list', exact: true });
  const buttons = fortunes.getByRole('button');
  const first = fortunes.getByRole('button', { name: 'Fortune 1', exact: true });
  await expect(first).toBeInViewport();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(700);

  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));

  await expect(first).not.toBeAttached();
  const visibleNames = () => buttons.evaluateAll((elements) => elements
    .filter((element) => {
      const bounds = element.getBoundingClientRect();
      return bounds.bottom > 0 && bounds.top < window.innerHeight;
    })
    .map((element) => element.textContent));
  await expect.poll(visibleNames).not.toEqual([]);
  expect(await buttons.count()).toBeLessThan(200);
});

for (const theme of ['dark', 'light']) {
  test(`fortune category text remains readable through idle, hover and selection in ${theme}`, async ({ page }) => {
    await page.goto(fixture.origin);
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    const buttons = page.getByRole('region', { name: "Fortune list" }).getByRole('button');
    await expect(buttons.first()).toBeVisible();
    const names = await buttons.allTextContents();
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      await page.getByRole('button', { name: 'Reset selection' }).click();
      const button = page.getByRole('button', { name, exact: true });
      await expect(button).toBeVisible();
      for (const state of ['idle', 'hover', 'selected']) {
        if (state === 'hover') await button.hover();
        if (state === 'selected') {
          await button.click();
          await page.getByRole('button', { name: 'Reset selection' }).hover();
          await expect(button).toHaveAttribute('aria-current', 'true');
        }
        const sample = await readTextContrast(button);
        expect.soft(sample.ratio, `${name} ${state}: ${sample.color} on ${sample.backgroundColor}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
}
