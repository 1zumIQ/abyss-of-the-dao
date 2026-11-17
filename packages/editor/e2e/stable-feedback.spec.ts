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

import { messages as authoringMessages } from '../src/authoring/ui/messages';
import { messages as openingPresetMessages } from '../src/authoring/ui/editor/opening-presets/messages';
import { startStableFeedbackFixture } from './fixtures/stable-feedback/server';

let server: Awaited<ReturnType<typeof startStableFeedbackFixture>>;
const evidence = '/tmp/daoyuan-editor-stable-feedback';
test.beforeAll(async () => {
  test.setTimeout(90_000);
  await mkdir(evidence, { recursive: true });
  server = await startStableFeedbackFixture();
});
test.afterAll(async () => { await server?.close(); });

const ui = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) =>
  translate(uiMessages, 'en', key, parameters);
const authoring = (key: keyof typeof authoringMessages.en, parameters?: MessageParameters) =>
  translate(authoringMessages, 'en', key, parameters);
const presets = (key: keyof typeof openingPresetMessages.en, parameters?: MessageParameters) =>
  translate(openingPresetMessages, 'en', key, parameters);
/** The name of a field's error hint and of the details it opens. */
const errorHint = (label: string) => ui('viewFeedback', { label, tone: ui('error') });
const errorDetails = (label: string) => ui('feedbackDetails', { label, tone: ui('error') });
// The fixture's rename dialog, its field and the opening preset it moves.
const dialogTitle = 'Change name';
const dialogFieldName = 'Name';
const movedPreset = '青丘';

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

    test('fixed help preserves creation controls as the name changes', async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(`${server.origin}/character`);
      await expect(page).toHaveTitle('Stable feedback fixture');
      const input = page.getByRole('textbox', { name: authoring('charactercreateform.characterName'), exact: true });
      const submit = page.getByRole('button', { name: authoring('charactercreateform.startCreating'), exact: true });
      await expect(input).toBeVisible();
      await settleAnimations(page);
      const originalInput = await bounds(input);
      const originalButton = await bounds(submit);
      await screenshot(page, 'help-initial', width);
      await input.fill('林青');
      await settleAnimations(page);
      await expectSameBounds(input, originalInput);
      await expectSameBounds(submit, originalButton);
      await screenshot(page, 'help', width);
      const workTitle = authoring('charactercreateform.characterWorkTitle');
      const help = page.getByRole('button', { name: ui('viewHelpFor', { label: workTitle }), exact: true });
      await help.focus();
      await expect(page.getByRole('tooltip')).toContainText(authoring('charactercreateform.workTitle', { value1: '' }).trim());
      await settleAnimations(page);
      await expectSameBounds(submit, originalButton);
      await screenshot(page, 'help-open', width);
      await page.keyboard.press('Escape');
      await expect(help).toBeFocused();
      await input.fill('长名称'.repeat(12));
      await settleAnimations(page);
      await expectSameBounds(input, originalInput);
      await expectSameBounds(submit, originalButton);
      await expectNoPageOverflow(page);
      // The creation form has no accessible name, so it is found by its element.
      await expectContainedHorizontally(submit, page.locator('form'));
      await page.emulateMedia({ forcedColors: 'active' });
      await input.focus();
      await screenshot(page, 'help-forced-colors', width);
      await page.emulateMedia({ forcedColors: 'none' });
      expect(errors).toEqual([]);
    });

    for (const kind of ['character', 'package'] as const) {
      test(`opened ${kind} help wraps a legal unbroken value without moving controls`, async ({ page }) => {
        await page.goto(`${server.origin}/${kind}`);
        const input = page.getByRole('textbox', {
          name: authoring(kind === 'character' ? 'charactercreateform.characterName' : 'packagecreateform.packageId'),
          exact: true,
        });
        const submit = page.getByRole('button', {
          name: authoring(kind === 'character' ? 'charactercreateform.startCreating' : 'packagecreateform.createMod'),
          exact: true,
        });
        const value = 'a'.repeat(kind === 'character' ? 100 : 64);
        await input.fill(value);
        await input.press('Tab');
        await expect(input).toHaveValue(value);
        await expect(input).toHaveAttribute('aria-invalid', 'false');
        await settleAnimations(page);
        const originalInput = await bounds(input);
        const originalButton = await bounds(submit);
        const helpLabel = authoring(kind === 'character' ? 'charactercreateform.characterWorkTitle' : 'packagecreateform.packageIdentifier');
        const help = page.getByRole('button', { name: ui('viewHelpFor', { label: helpLabel }), exact: true });
        await help.focus();
        await expect(page.getByRole('tooltip')).toContainText(value);
        const details = page.getByRole('tooltip');
        await expect(details).toContainText(value);
        await settleAnimations(page);
        await screenshot(page, `help-long-${kind}`, width);
        await expectSameBounds(input, originalInput);
        await expectSameBounds(submit, originalButton);
        await expectNoPageOverflow(page);
        await page.keyboard.press('Escape');
        await expect(help).toBeFocused();
      });
    }

    test('input errors expose accessible pointer and keyboard details without shifting', async ({ page }) => {
      await page.goto(`${server.origin}/character`);
      const name = authoring('charactercreateform.characterName');
      const input = page.getByRole('textbox', { name, exact: true });
      const submit = page.getByRole('button', { name: authoring('charactercreateform.startCreating'), exact: true });
      await expect(input).toBeVisible();
      await settleAnimations(page);
      const originalInput = await bounds(input);
      const originalButton = await bounds(submit);
      await input.fill('错误_名称');
      await input.press('Tab');
      await expect(input).toHaveAttribute('aria-invalid', 'true');
      const errorMessage = await page.getByRole('alert').innerText();
      expect(errorMessage).toMatch(/\S/u);
      await expect(input).toHaveAccessibleDescription(errorMessage);
      const hint = page.getByRole('button', { name: errorHint(name), exact: true });
      await expect(hint).toBeVisible();
      // Blur creates the hint after the browser chooses its first Tab target.
      await input.focus();
      await input.press('Tab');
      await expect(hint).toBeFocused();
      await settleAnimations(page);
      await expectSameBounds(input, originalInput);
      await expectSameBounds(submit, originalButton);
      await screenshot(page, 'input', width);
      await hint.press('Enter');
      const details = page.getByRole('dialog', { name: errorDetails(name), exact: true });
      await expect(details).toBeVisible();
      await expect(details).toContainText(errorMessage);
      await expectSameBounds(submit, originalButton);
      await screenshot(page, 'input-open', width);
      await page.keyboard.press('Escape');
      await expect(hint).toBeFocused();
      await expect(details).toBeHidden();
      await hint.press('Space');
      await expect(details).toBeVisible();
      await page.keyboard.press('Escape');
      await hint.click();
      await expect(details).toBeVisible();
      await page.keyboard.press('Escape');
      await input.fill('林青');
      await expect(input).toHaveAttribute('aria-invalid', 'false');
      await expect(hint).toHaveCount(0);
      await expectSameBounds(input, originalInput);
      await expectSameBounds(submit, originalButton);
      await expectNoPageOverflow(page);
    });

    test('operation success preserves the preset list and creation controls', async ({ page }) => {
      await page.goto(`${server.origin}/success`);
      const list = page.getByRole('list', { name: presets('openingpresetsworkspace.presetOrder') });
      const create = page.getByRole('button', { name: presets('openingpresetsworkspace.newCompleteOpening'), exact: true });
      await expect(list).toBeVisible();
      await settleAnimations(page);
      const originalList = await bounds(list);
      const originalButton = await bounds(create);
      await screenshot(page, 'success-initial', width);
      await page.getByRole('button', {
        name: presets('openingpresetsworkspace.movePresetDown', { value1: movedPreset }),
        exact: true,
      }).click();
      const actions = presets('openingpresetsworkspace.openingPresetActions');
      await expect(page.getByRole('status', { name: actions })
        .filter({ hasText: presets('openingpresetsworkspace.completed') })).toBeVisible();
      await expect(list.getByRole('listitem').nth(1)).toContainText(movedPreset);
      await settleAnimations(page);
      await expectSameBounds(list, originalList);
      await expectSameBounds(create, originalButton);
      await expectNoPageOverflow(page);
      await screenshot(page, 'success', width);
      await page.getByRole('button', { name: ui('viewFeedback', { label: actions, tone: ui('success') }), exact: true }).click();
      await expect(page.getByRole('dialog', { name: ui('feedbackDetails', { label: actions, tone: ui('success') }), exact: true }))
        .toContainText(presets('openingpresetsworkspace.presetOrderUpdated'));
      await expectSameBounds(list, originalList);
      await screenshot(page, 'success-open', width);
    });

    test('dialog validation and long detail wrapping preserve dialog geometry', async ({ page }) => {
      await page.goto(`${server.origin}/dialog`);
      const dialog = page.getByRole('dialog', { name: dialogTitle, exact: true });
      const input = page.getByRole('textbox', { name: dialogFieldName, exact: true });
      const confirm = page.getByRole('button', { name: authoring('promptdialogcontent.confirm'), exact: true });
      await expect(dialog).toBeVisible();
      await settleAnimations(page);
      const originalDialog = await bounds(dialog);
      const originalInput = await bounds(input);
      const originalButton = await bounds(confirm);
      await screenshot(page, 'dialog-initial', width);
      await confirm.click();
      await expect(input).toHaveAttribute('aria-invalid', 'true');
      await expect(input).toHaveAccessibleDescription(/Invalid name/);
      await settleAnimations(page);
      await expectSameBounds(dialog, originalDialog);
      await expectSameBounds(input, originalInput);
      await expectSameBounds(confirm, originalButton);
      await screenshot(page, 'dialog', width);
      const hint = page.getByRole('button', { name: errorHint(dialogFieldName), exact: true });
      await hint.click();
      const details = page.getByRole('dialog', { name: errorDetails(dialogFieldName), exact: true });
      await expect(details).toBeVisible();
      // The fixture's error ends in one long unbroken token, which must wrap inside the details.
      await expect(details).toContainText('longtoken');
      await settleAnimations(page);
      await expectContainedHorizontally(details, await viewport(page));
      expect(await details.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
      await expectSameBounds(dialog, originalDialog);
      await expectSameBounds(input, originalInput);
      await expectSameBounds(confirm, originalButton);
      await screenshot(page, 'dialog-open', width);
      await page.keyboard.press('Escape');
      await expect(hint).toBeFocused();
      await expect(dialog).toBeVisible();
      await input.fill('林青');
      await expect(hint).toHaveCount(0);
      await expectSameBounds(dialog, originalDialog);
      await expectSameBounds(input, originalInput);
      await expectSameBounds(confirm, originalButton);
      await expectNoPageOverflow(page);
      await input.press('Enter');
      await expect(dialog).toBeHidden();
    });

  });
}
