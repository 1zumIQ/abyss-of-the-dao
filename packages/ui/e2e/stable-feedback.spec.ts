import { mkdir } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import {
  bounds,
  expectContainedHorizontally,
  expectNoPageOverflow,
  expectSameBounds,
  settleAnimations,
} from '@daoyuan/config/testing/browser-geometry';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';
import { startStableFeedbackFixture } from './fixtures/stable-feedback/server';

let server: Awaited<ReturnType<typeof startStableFeedbackFixture>>;
const evidence = '/tmp/daoyuan-ui-stable-feedback';
test.beforeAll(async () => {
  test.setTimeout(90_000);
  await mkdir(evidence, { recursive: true });
  server = await startStableFeedbackFixture();
});
test.afterAll(async () => { await server?.close(); });

const ui = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) =>
  translate(uiMessages, 'en', key, parameters);

/** Saves the settled page as evidence for a side-by-side check. */
async function screenshot(page: Page, kind: string, width: number) {
  await settleAnimations(page);
  await page.screenshot({ path: `${evidence}/after-${kind}-${width}.png`, scale: 'css' });
}

/** The layout viewport, without a scrollbar. */
async function viewport(page: Page) {
  return page.evaluate(() => ({
    x: 0, y: 0, width: document.documentElement.clientWidth, height: document.documentElement.clientHeight,
  }));
}

test.use({ isMobile: false, hasTouch: false });

test('a wrapped dialog title stays clear of the close button on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${server.origin}/dialog`);
  const dialog = page.getByRole('dialog');
  const close = await bounds(dialog.getByRole('button', { name: ui('close') }));
  const overlapsClose = await dialog.getByRole('heading').evaluate((heading, button) => {
    const range = document.createRange();
    range.selectNodeContents(heading);
    return [...range.getClientRects()].some((line) =>
      line.bottom > button.y && line.top < button.y + button.height &&
      line.right > button.x && line.left < button.x + button.width);
  }, close);
  expect(overlapsClose).toBe(false);
});

test('select arrow stays centered when adjacent content makes its grid row taller', async ({ page }) => {
  await page.goto(`${server.origin}/native-select`);
  const select = page.getByRole('combobox', { name: 'Entry type' });
  const control = await bounds(select);
  // The arrow is a decorative icon beside the native control, outside the accessibility tree.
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
      // The fixture's help is labelled "Full help" and holds 80 numbered paragraphs.
      const help = page.getByRole('button', { name: ui('viewHelpFor', { label: 'Full help' }), exact: true });
      await expect(help).toBeVisible();
      await settleAnimations(page);
      const originalButton = await bounds(help);
      await help.focus();
      await expect(page.getByRole('tooltip')).toContainText('Paragraph 80:');
      const firstParagraph = page.getByText('Paragraph 1: Complete help content tests reading and internal scrolling in a bounded viewport.', { exact: true }).first();
      const lastParagraph = page.getByText('Paragraph 80: Complete help content tests reading and internal scrolling in a bounded viewport.', { exact: true }).first();
      await expect(firstParagraph).toBeInViewport();
      await expectContainedHorizontally(firstParagraph, await viewport(page));
      await expect(lastParagraph).not.toBeInViewport();
      await screenshot(page, 'help-long-scroll', width);
      await firstParagraph.hover();
      await page.mouse.wheel(0, 30_000);
      await expect(lastParagraph).toBeInViewport();
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      await screenshot(page, 'help-long-scroll-end', width);
      await expectSameBounds(help, originalButton);
      await expectNoPageOverflow(page);
      await page.keyboard.press('Escape');
      await expect(help).toBeFocused();
    });

  });
}
