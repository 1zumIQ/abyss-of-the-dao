import { mkdir } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { startStableFeedbackFixture } from './fixtures/stable-feedback/server';

let server: Awaited<ReturnType<typeof startStableFeedbackFixture>>;
const evidence = '/tmp/daoyuan-ui-stable-feedback';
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

test('select arrow stays centered when adjacent content makes its grid row taller', async ({ page }) => {
  await page.goto(`${server.origin}/native-select`);
  const select = page.getByRole('combobox', { name: 'Entry type' });
  const control = await bounds(select);
  const arrow = await bounds(select.locator('..').locator('svg'));
  expect(Math.abs((arrow.y + arrow.height / 2) - (control.y + control.height / 2))).toBeLessThanOrEqual(1);
});

for (const width of [1440, 390]) {
  test.describe(`stable feedback at ${width}px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
    });

    test('long shared help remains bounded and scrolls internally', async ({ page }) => {
      await page.goto(`${server.origin}/long-help`);
      const help = page.getByRole('button', { name: "View help for Full help", exact: true });
      await expect(help).toBeVisible();
      await settle(page);
      const originalButton = await bounds(help);
      await help.focus();
      await expect(page.getByRole('tooltip')).toContainText('Paragraph 80:');
      const firstParagraph = page.getByText('Paragraph 1: Complete help content tests reading and internal scrolling in a bounded viewport.', { exact: true }).first();
      const lastParagraph = page.getByText('Paragraph 80: Complete help content tests reading and internal scrolling in a bounded viewport.', { exact: true }).first();
      await expect(firstParagraph).toBeInViewport();
      const contentBounds = await bounds(firstParagraph);
      expect(contentBounds.x).toBeGreaterThanOrEqual(0);
      expect(contentBounds.x + contentBounds.width).toBeLessThanOrEqual(width);
      await expect(lastParagraph).not.toBeInViewport();
      await screenshot(page, 'help-long-scroll', width);
      await firstParagraph.hover();
      await page.mouse.wheel(0, 30_000);
      await expect(lastParagraph).toBeInViewport();
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      await screenshot(page, 'help-long-scroll-end', width);
      await unchanged(help, originalButton);
      await noHorizontalOverflow(page);
      await page.keyboard.press('Escape');
      await expect(help).toBeFocused();
    });

  });
}
