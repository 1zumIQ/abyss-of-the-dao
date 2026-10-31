import { expect, test } from '@playwright/test';

import { startEntryLayoutFixture } from './fixtures/entry-layout/server';
import type { StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';

let fixture: StaticReactSpa;
test.beforeAll(async () => {
  fixture = await startEntryLayoutFixture();
});
test.afterAll(async () => { await fixture?.close(); });

const cases = [
  [320, false],
  [320, true],
  [390, false],
  [768, false],
  [768, true],
  [1440, false],
  [1440, true],
] as const;

for (const [width, cover] of cases) {
  test(`basic information layout at ${width}px ${cover ? 'with' : 'without'} a cover`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(`${fixture.origin}/workshop/drafts/layout/basic${cover ? '?cover' : ''}`);
    await expect(page.getByRole('heading', { name: 'Basic information', exact: true })).toBeVisible();
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((image) => image.complete
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            image.addEventListener('load', () => resolve(), { once: true });
            image.addEventListener('error', () => resolve(), { once: true });
          })));
    });
    await expect(page.getByText(/Selected\s+0 \/ 5/u)).toBeVisible();
    const coverBox = await page.getByRole('region', { name: 'Work cover', exact: true }).boundingBox();
    expect(coverBox).not.toBeNull();
    for (const name of cover ? ['Remove', 'Upload'] : ['Upload']) {
      const buttonBox = await page.getByRole('button', { name, exact: true }).boundingBox();
      expect(buttonBox).not.toBeNull();
      expect(buttonBox!.x).toBeGreaterThanOrEqual(coverBox!.x);
      expect(buttonBox!.x + buttonBox!.width).toBeLessThanOrEqual(coverBox!.x + coverBox!.width);
    }
    if (cover) {
      const removeBox = await page.getByRole('button', { name: 'Remove', exact: true }).boundingBox();
      const uploadBox = await page.getByRole('button', { name: 'Upload', exact: true }).boundingBox();
      expect(Math.abs(removeBox!.height - uploadBox!.height)).toBeLessThan(1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`${width}-${cover ? 'cover' : 'empty'}.png`),
      fullPage: true,
    });
    if (!cover && (width === 390 || width === 1440)) {
      await page.getByRole('button', { name: 'Upload', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Upload work cover', exact: true });
      await expect(dialog.getByRole('button', { name: 'Select cover image', exact: true })).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Upload', exact: true })).toBeDisabled();
      await page.evaluate(async () => {
        await Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined)));
      });
      await dialog.screenshot({ path: test.info().outputPath(`${width}-upload-dialog.png`) });
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    }
  });
}
