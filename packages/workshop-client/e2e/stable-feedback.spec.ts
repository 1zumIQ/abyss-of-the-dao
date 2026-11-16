import { mkdir } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { startStableFeedbackFixture } from './fixtures/stable-feedback/server';

let server: Awaited<ReturnType<typeof startStableFeedbackFixture>>;
const evidence = '/tmp/daoyuan-workshop-client-stable-feedback';
test.beforeAll(async () => {
  test.setTimeout(90_000);
  await mkdir(evidence, { recursive: true });
  server = await startStableFeedbackFixture();
});
test.afterAll(async () => { await server?.close(); });

async function settle(page: Page) {
  await page.evaluate(async () => {
    await Promise.all(document.getAnimations().filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity).map((animation) => animation.finished.catch(() => undefined)));
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
}
async function bounds(locator: Locator) {
  const rect = await locator.boundingBox();
  expect(rect).not.toBeNull();
  return rect!;
}
async function unchanged(locator: Locator, before: Awaited<ReturnType<typeof bounds>>) {
  const after = await bounds(locator);
  for (const coordinate of ['x', 'y', 'width', 'height'] as const) {
    expect(Math.abs(after[coordinate] - before[coordinate]), `${coordinate} changed`).toBeLessThanOrEqual(1);
  }
}
async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}
async function screenshot(page: Page, kind: string, width: number) {
  await settle(page);
  await page.screenshot({ path: `${evidence}/after-${kind}-${width}.png`, scale: 'css' });
}

test.use({ isMobile: false, hasTouch: false });

for (const width of [1440, 390]) {
  test.describe(`stable feedback at ${width}px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
    });

    test('stale note pauses the content and recovery preserves local state', async ({ page }) => {
      await page.goto(`${server.origin}/stale`);
      const input = page.getByLabel('Name being edited', { exact: true });
      const save = page.getByRole('button', { name: 'Save content', exact: true, includeHidden: true });
      await expect(input).toBeVisible();
      await input.fill('尚未保存的本地编辑');
      await settle(page);
      const originalInput = await bounds(input);
      const originalButton = await bounds(save);
      await screenshot(page, 'stale-initial', width);
      await page.getByRole('button', { name: 'Fail refresh' }).click();
      // The note stands above the paused content, as the management boards draw a failed refresh.
      const note = page.getByRole('status').filter({ hasText: 'Refreshing failed' });
      await expect(note).toBeVisible();
      await expect(note).toContainText(/^Showing the data from .+\. Refreshing failed, so its actions are paused until it works\./u);
      const noteBounds = await bounds(note);
      expect(noteBounds.y + noteBounds.height).toBeLessThanOrEqual((await bounds(input)).y);
      await expect(input).toBeDisabled();
      await expect(save).toBeDisabled();
      await expect(input).toHaveValue('尚未保存的本地编辑');
      await screenshot(page, 'stale', width);
      const retry = note.getByRole('button', { name: 'Retry', exact: true });
      await expect(retry).toBeEnabled();
      await retry.focus();
      await expect(retry).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(input).not.toBeFocused();
      await expect(save).not.toBeFocused();
      await retry.click();
      await expect(note).toBeHidden();
      await expect(input).toBeEnabled();
      await expect(save).toBeEnabled();
      await expect(input).toHaveValue('尚未保存的本地编辑');
      await settle(page);
      await unchanged(input, originalInput);
      await unchanged(save, originalButton);
      await save.click();
      await expect(page.getByRole('status').filter({ hasText: 'Save count' })).toContainText('Save count: 1');
      await noHorizontalOverflow(page);
    });
  });
}

test('compact stale note keeps its retry inside a narrow page', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto(`${server.origin}/stale`);
  const input = page.getByLabel('Name being edited', { exact: true });
  await expect(input).toBeVisible();
  await page.getByRole('button', { name: 'Fail refresh' }).click();
  const note = page.getByRole('status').filter({ hasText: 'Refreshing failed' });
  await expect(note).toBeVisible();
  const noteBounds = await bounds(note);
  const retry = await bounds(note.getByRole('button', { name: 'Retry', exact: true }));
  expect(retry.x).toBeGreaterThanOrEqual(noteBounds.x);
  expect(retry.x + retry.width).toBeLessThanOrEqual(noteBounds.x + noteBounds.width);
  expect(retry.x + retry.width).toBeLessThanOrEqual(320);
  await noHorizontalOverflow(page);
  await screenshot(page, 'stale-compact', 320);
});
