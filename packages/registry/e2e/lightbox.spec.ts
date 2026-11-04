import { expect, test } from '@playwright/test';

import { compileFixtureStyles, startStaticReactSpa, type StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';

let fixture: StaticReactSpa;
test.beforeAll(async () => {
  fixture = await startStaticReactSpa({
    directory: new URL('./fixtures/lightbox/', import.meta.url),
    conditions: ['cloudflare', 'style'],
    compiledStyles: await compileFixtureStyles(new URL('./styles.css', import.meta.url)),
  });
});
test.afterAll(async () => { await fixture?.close(); });

test('lightbox preserves portrait proportions when height is constrained', async ({ page }) => {
  const viewport = { width: 1440, height: 900 };
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${fixture.origin}/?lightbox&large-image`);
  await page.getByRole('button', { name: 'Open images' }).click();
  const image = page.getByRole('dialog').getByRole('img', { name: 'Image 1', exact: true });
  await expect(image).toBeVisible();
  const dimensions = await image.evaluate(async (element: HTMLImageElement) => {
    await element.decode();
    return { width: element.naturalWidth, height: element.naturalHeight };
  });
  const bounds = await image.boundingBox();
  if (!bounds) throw new Error('Selected image has no visible bounds');
  expect(bounds.width / bounds.height).toBeCloseTo(dimensions.width / dimensions.height, 2);
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height);
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`lightbox handles rapid reversal and closing mid-transition (${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.goto(`${fixture.origin}/?lightbox`);
    await page.getByRole('button', { name: 'Open images' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('img', { name: 'Image 1', exact: true })).toBeVisible();
    await expect.poll(() => dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(dialog.getByRole('img', { name: 'Image 3', exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Next image' })).toBeDisabled();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    await expect(dialog.getByRole('img', { name: 'Image 2', exact: true })).toBeVisible();
    const media = await dialog.getByRole('img', { name: 'Image 2', exact: true }).boundingBox();
    if (!media) throw new Error('Selected image has no visible bounds');
    // Raw pointer input exercises media before ongoing motion settles.
    await page.mouse.click(media.x + media.width / 2, media.y + media.height / 2);
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Previous image' }).click();
    await expect(dialog.getByRole('img', { name: 'Image 1', exact: true })).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await page.getByRole('button', { name: 'Open images' }).click();
    await expect(dialog.getByRole('img', { name: 'Image 1', exact: true })).toBeVisible();
    const touch = await page.context().newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 700, y: 400 }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 500, y: 400 }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touch.detach();
    await expect(dialog.getByRole('img', { name: 'Image 2', exact: true })).toBeVisible();
    await page.keyboard.press('Tab');
    await expect.poll(() => dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    await dialog.getByRole('button', { name: 'Close image preview' }).click();
    await expect(dialog).toBeHidden();
  });

}

test('lightbox resolves an uncached second neighbor after rapid navigation', async ({ page }) => {
  let releaseImage!: () => void;
  const heldImage = new Promise<void>((resolve) => { releaseImage = resolve; });
  await page.route('**/motion-third.svg', async (route) => {
    await heldImage;
    await route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="gold"/></svg>',
    });
  });
  await page.goto(`${fixture.origin}/?lightbox&delayed-image`);
  await page.getByRole('button', { name: 'Open images' }).click();
  await expect.poll(() => page.getByRole('dialog').evaluate((element) => element.contains(document.activeElement))).toBe(true);
  const requested = page.waitForRequest('**/motion-third.svg');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await requested;
  releaseImage();
  const image = page.getByRole('dialog').getByRole('img', { name: 'Image 3', exact: true });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true);
});
