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
