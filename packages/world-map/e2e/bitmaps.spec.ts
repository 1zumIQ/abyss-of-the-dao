import { expect, test, type Page } from '@playwright/test';
import { served } from '../tooling/kit/browser';

/** Red, green and blue of pictures that are all of one size. */
const COLOURS = [[200, 0, 0], [0, 200, 0], [0, 0, 200], [200, 200, 0]] as const;
const onFixture = (page: Page, use: () => Promise<void>) => served('e2e/fixtures/bitmaps/index.html', async (url) => {
  await page.goto(url);
  await page.waitForFunction(() => document.title === 'ready');
  await use();
});

test('every decoded picture still shows its own paint once all of them have come', async ({ page }) => {
  await onFixture(page, async () => {
    expect(await page.evaluate((colours) => window.bitmaps.decoded(colours), COLOURS)).toEqual(COLOURS);
  });
});

test('every sheet that the page sends still shows its own letters once all of them have come', async ({ page }) => {
  await onFixture(page, async () => {
    expect(await page.evaluate((colours) => window.bitmaps.sent(colours), COLOURS)).toEqual(COLOURS);
  });
});
