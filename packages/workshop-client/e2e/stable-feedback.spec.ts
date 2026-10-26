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

    test('stale warning remains visible and recovery preserves disabled local state', async ({ page }) => {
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
      const warning = page.getByRole('alert', { name: "Outdated data" }).filter({ hasText: "Paused" });
      await expect(warning).toBeVisible();
      const triggerBounds = await bounds(page.getByRole('button', { name: 'Fail refresh' }));
      const warningBounds = await bounds(warning);
      expect(warningBounds.y).toBeLessThan(triggerBounds.y + triggerBounds.height);
      expect(warningBounds.y + warningBounds.height).toBeGreaterThan(triggerBounds.y);
      await expect(input).toBeDisabled();
      await expect(save).toBeDisabled();
      await expect(input).toHaveValue('尚未保存的本地编辑');
      await settle(page);
      await unchanged(input, originalInput);
      await unchanged(save, originalButton);
      await screenshot(page, 'stale', width);
      await page.getByRole('button', { name: 'View Outdated data warning', exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'Outdated data warning', exact: true })).toBeVisible();
      await expect(input).toBeDisabled();
      await unchanged(input, originalInput);
      await screenshot(page, 'stale-open', width);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'Outdated data warning', exact: true })).toBeHidden();
      await expect(page.getByRole('button', { name: 'View Outdated data warning', exact: true })).toBeFocused();
      const retry = page.getByRole('button', { name: "Reload latest data", exact: true });
      await expect(retry).toBeEnabled();
      await retry.focus();
      await expect(retry).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(input).not.toBeFocused();
      await expect(save).not.toBeFocused();
      await retry.click();
      await expect(input).toBeEnabled();
      await expect(save).toBeEnabled();
      await expect(input).toHaveValue('尚未保存的本地编辑');
      await unchanged(input, originalInput);
      await unchanged(save, originalButton);
      await save.click();
      await expect(page.getByRole('status')).toContainText('Save count: 1');
      await noHorizontalOverflow(page);
    });
  });
}

test('compact stale feedback shares a narrow toolbar without clipping its actions', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto(`${server.origin}/stale`);
  const trigger = page.getByRole('button', { name: 'Fail refresh' });
  const input = page.getByLabel('Name being edited', { exact: true });
  await expect(input).toBeVisible();
  await settle(page);
  const originalInput = await bounds(input);
  await trigger.click();
  const warning = page.getByRole('alert', { name: "Outdated data" });
  await expect(warning).toContainText("Paused");
  const triggerBounds = await bounds(trigger);
  const warningBounds = await bounds(warning);
  expect(warningBounds.y).toBeLessThan(triggerBounds.y + triggerBounds.height);
  await unchanged(input, originalInput);
  const hint = await bounds(page.getByRole('button', { name: 'View Outdated data warning' }));
  const retry = await bounds(page.getByRole('button', { name: "Reload latest data" }));
  expect(hint.x + hint.width).toBeLessThanOrEqual(retry.x);
  expect(retry.x + retry.width).toBeLessThanOrEqual(320);
  await noHorizontalOverflow(page);
  await screenshot(page, 'stale-compact', 320);
});
