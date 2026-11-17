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
import { messages as workshopShellMessages } from '../src/shell/messages';
import { startStableFeedbackFixture } from './fixtures/stable-feedback/server';

let server: Awaited<ReturnType<typeof startStableFeedbackFixture>>;
const evidence = '/tmp/daoyuan-workshop-client-stable-feedback';
test.beforeAll(async () => {
  test.setTimeout(90_000);
  await mkdir(evidence, { recursive: true });
  server = await startStableFeedbackFixture();
});
test.afterAll(async () => { await server?.close(); });

const shell = (key: keyof typeof workshopShellMessages.en, parameters?: MessageParameters) =>
  translate(workshopShellMessages, 'en', key, parameters);
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
// The fixture's own form: an edited name, its save button and a control that fails the next refresh.
const inputName = 'Name being edited';
const saveName = 'Save content';
const failRefreshName = 'Fail refresh';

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

for (const width of [1440, 390]) {
  test.describe(`stable feedback at ${width}px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
    });

    test('stale note pauses the content and recovery preserves local state', async ({ page }) => {
      await page.goto(`${server.origin}/stale`);
      const input = page.getByLabel(inputName, { exact: true });
      const save = page.getByRole('button', { name: saveName, exact: true, includeHidden: true });
      await expect(input).toBeVisible();
      await input.fill('尚未保存的本地编辑');
      await settleAnimations(page);
      const originalInput = await bounds(input);
      const originalButton = await bounds(save);
      await screenshot(page, 'stale-initial', width);
      await page.getByRole('button', { name: failRefreshName }).click();
      // The note stands above the paused content, as the management boards draw a failed refresh.
      const note = page.getByRole('status').filter({ hasText: shell('stalenote.refreshingFailed') });
      await expect(note).toBeVisible();
      const age = escape(shell('stalenote.showingFrom', { subject: shell('stalenote.data'), time: '\0' })).replace('\0', '.+');
      await expect(note).toContainText(new RegExp(`^${age} ${escape(shell('stalenote.refreshingFailed'))}`, 'u'));
      const noteBounds = await bounds(note);
      expect(noteBounds.y + noteBounds.height).toBeLessThanOrEqual((await bounds(input)).y);
      await expect(input).toBeDisabled();
      await expect(save).toBeDisabled();
      await expect(input).toHaveValue('尚未保存的本地编辑');
      await screenshot(page, 'stale', width);
      const retry = note.getByRole('button', { name: shell('stalenote.retry'), exact: true });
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
      await settleAnimations(page);
      await expectSameBounds(input, originalInput);
      await expectSameBounds(save, originalButton);
      await save.click();
      await expect(page.getByRole('status').filter({ hasText: 'Save count' })).toContainText('Save count: 1');
      await expectNoPageOverflow(page);
    });
  });
}

test('compact stale note keeps its retry inside a narrow page', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto(`${server.origin}/stale`);
  const input = page.getByLabel(inputName, { exact: true });
  await expect(input).toBeVisible();
  await page.getByRole('button', { name: failRefreshName }).click();
  const note = page.getByRole('status').filter({ hasText: shell('stalenote.refreshingFailed') });
  await expect(note).toBeVisible();
  const retry = note.getByRole('button', { name: shell('stalenote.retry'), exact: true });
  await expectContainedHorizontally(retry, note);
  await expectContainedHorizontally(retry, await viewport(page));
  await expectNoPageOverflow(page);
  await screenshot(page, 'stale-compact', 320);
});
