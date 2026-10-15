import { mkdir } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { startStableFeedbackServer } from './fixtures/stable-feedback-server';

let server: Awaited<ReturnType<typeof startStableFeedbackServer>>;
const evidence = '/tmp/daoyuan-stable-feedback';
test.beforeAll(async () => {
  test.setTimeout(90_000);
  await mkdir(evidence, { recursive: true });
  server = await startStableFeedbackServer(process.env.STABLE_FEEDBACK_BASELINE);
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
      const input = page.getByRole('textbox', { name: "Character name", exact: true });
      const submit = page.getByRole('button', { name: "Start creating", exact: true });
      await expect(input).toBeVisible();
      await settle(page);
      const originalInput = await bounds(input);
      const originalButton = await bounds(submit);
      await screenshot(page, 'help-initial', width);
      await input.fill('林青');
      await settle(page);
      await unchanged(input, originalInput);
      await unchanged(submit, originalButton);
      await screenshot(page, 'help', width);
      const help = page.getByRole('button', { name: /Character work title/ });
      await help.click();
      await expect(page.getByText("Work title: ", { exact: false })).toBeVisible();
      await settle(page);
      await unchanged(submit, originalButton);
      await screenshot(page, 'help-open', width);
      await page.keyboard.press('Escape');
      await expect(help).toBeFocused();
      await input.fill('长名称'.repeat(12));
      await settle(page);
      await unchanged(input, originalInput);
      await unchanged(submit, originalButton);
      await noHorizontalOverflow(page);
      const formBounds = await bounds(page.locator('form'));
      const buttonBounds = await bounds(submit);
      expect(buttonBounds.x).toBeGreaterThanOrEqual(formBounds.x);
      expect(buttonBounds.x + buttonBounds.width).toBeLessThanOrEqual(formBounds.x + formBounds.width);
      await page.emulateMedia({ forcedColors: 'active' });
      await input.focus();
      await screenshot(page, 'help-forced-colors', width);
      await page.emulateMedia({ forcedColors: 'none' });
      expect(errors).toEqual([]);
    });

    for (const kind of ['character', 'package'] as const) {
      test(`opened ${kind} help wraps a legal unbroken value without moving controls`, async ({ page }) => {
        await page.goto(`${server.origin}/${kind}`);
        const input = page.getByRole('textbox', { name: kind === 'character' ? "Character name" : "Package ID", exact: true });
        const submit = page.getByRole('button', { name: kind === 'character' ? "Start creating" : "Create MOD", exact: true });
        const value = 'a'.repeat(kind === 'character' ? 100 : 64);
        await input.fill(value);
        await input.press('Tab');
        await expect(input).toHaveValue(value);
        await expect(input).toHaveAttribute('aria-invalid', 'false');
        await settle(page);
        const originalInput = await bounds(input);
        const originalButton = await bounds(submit);
        const helpLabel = kind === 'character' ? 'Character work title' : 'Package identifier';
        const help = page.getByRole('button', { name: `View help for ${helpLabel}`, exact: true });
        await help.click();
        const details = page.getByRole('dialog', { name: `Help for ${helpLabel}`, exact: true });
        await expect(details).toContainText(value);
        await settle(page);
        await screenshot(page, `help-long-${kind}`, width);
        const contentWidth = await details.evaluate((element) => ({ scroll: element.scrollWidth, client: element.clientWidth }));
        expect(contentWidth.scroll).toBeLessThanOrEqual(contentWidth.client);
        const detailBounds = await bounds(details);
        expect(detailBounds.x).toBeGreaterThanOrEqual(0);
        // Radix rounds position to device pixels; allow a fractional CSS pixel at the edge.
        expect(detailBounds.x + detailBounds.width).toBeLessThanOrEqual(width + 1);
        expect(detailBounds.height).toBeLessThanOrEqual(page.viewportSize()!.height);
        await unchanged(input, originalInput);
        await unchanged(submit, originalButton);
        await noHorizontalOverflow(page);
        await page.keyboard.press('Escape');
        await expect(help).toBeFocused();
      });
    }

    test('long shared help remains bounded and scrolls internally', async ({ page }) => {
      await page.goto(`${server.origin}/long-help`);
      const help = page.getByRole('button', { name: "View help for Full help", exact: true });
      await expect(help).toBeVisible();
      await settle(page);
      const originalButton = await bounds(help);
      await help.click();
      const details = page.getByRole('dialog', { name: 'Help for Full help', exact: true });
      await expect(details).toBeVisible();
      await settle(page);
      const detailBounds = await bounds(details);
      await screenshot(page, 'help-long-scroll', width);
      expect(detailBounds.y).toBeGreaterThanOrEqual(0);
      expect(detailBounds.y + detailBounds.height).toBeLessThanOrEqual(page.viewportSize()!.height);
      const scroll = await details.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
        return { top: element.scrollTop, height: element.clientHeight, total: element.scrollHeight };
      });
      expect(scroll.total).toBeGreaterThan(scroll.height);
      expect(scroll.top).toBeGreaterThan(0);
      await expect(details.getByText('Paragraph 80:', { exact: false })).toBeInViewport();
      await screenshot(page, 'help-long-scroll-end', width);
      await unchanged(help, originalButton);
      await noHorizontalOverflow(page);
      await page.keyboard.press('Escape');
      await expect(help).toBeFocused();
    });

    test('input errors expose accessible pointer and keyboard details without shifting', async ({ page }) => {
      await page.goto(`${server.origin}/character`);
      const input = page.getByRole('textbox', { name: "Character name", exact: true });
      const submit = page.getByRole('button', { name: "Start creating", exact: true });
      await expect(input).toBeVisible();
      await settle(page);
      const originalInput = await bounds(input);
      const originalButton = await bounds(submit);
      await input.fill('错误_名称');
      await input.press('Tab');
      await expect(input).toHaveAttribute('aria-invalid', 'true');
      const errorMessage = await page.getByRole('alert').innerText();
      expect(errorMessage).toMatch(/\S/u);
      await expect(input).toHaveAccessibleDescription(errorMessage);
      const hint = page.getByRole('button', { name: 'View Character name error', exact: true });
      await expect(hint).toBeVisible();
      // Blur creates the hint after the browser chooses its first Tab target.
      await input.focus();
      await input.press('Tab');
      await expect(hint).toBeFocused();
      await settle(page);
      await unchanged(input, originalInput);
      await unchanged(submit, originalButton);
      await screenshot(page, 'input', width);
      await hint.press('Enter');
      const details = page.getByRole('dialog', { name: 'Character name error', exact: true });
      await expect(details).toBeVisible();
      await expect(details).toContainText(errorMessage);
      await unchanged(submit, originalButton);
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
      await unchanged(input, originalInput);
      await unchanged(submit, originalButton);
      await noHorizontalOverflow(page);
    });

    test('operation success preserves the preset list and creation controls', async ({ page }) => {
      await page.goto(`${server.origin}/success`);
      const list = page.getByRole('list', { name: "Preset order" });
      const create = page.getByRole('button', { name: "Create complete opening", exact: true });
      await expect(list).toBeVisible();
      await settle(page);
      const originalList = await bounds(list);
      const originalButton = await bounds(create);
      await screenshot(page, 'success-initial', width);
      await page.getByRole('button', { name: "Move preset 青丘 down", exact: true }).click();
      await expect(page.getByRole('status', { name: "Opening preset actions" }).filter({ hasText: "Completed" })).toBeVisible();
      await expect(list.getByRole('listitem').first()).toContainText('山门');
      await settle(page);
      await unchanged(list, originalList);
      await unchanged(create, originalButton);
      await noHorizontalOverflow(page);
      await screenshot(page, 'success', width);
      await page.getByRole('button', { name: 'View Opening preset actions feedback', exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'Opening preset actions feedback', exact: true })).toContainText('Preset order updated');
      await unchanged(list, originalList);
      await screenshot(page, 'success-open', width);
    });

    test('dialog validation and long detail wrapping preserve dialog geometry', async ({ page }) => {
      await page.goto(`${server.origin}/dialog`);
      const dialog = page.getByRole('dialog', { name: 'Change name', exact: true });
      const input = page.getByRole('textbox', { name: 'Name', exact: true });
      const confirm = page.getByRole('button', { name: "Confirm", exact: true });
      await expect(dialog).toBeVisible();
      await settle(page);
      const originalDialog = await bounds(dialog);
      const originalInput = await bounds(input);
      const originalButton = await bounds(confirm);
      await screenshot(page, 'dialog-initial', width);
      await confirm.click();
      await expect(input).toHaveAttribute('aria-invalid', 'true');
      await expect(input).toHaveAccessibleDescription(/Invalid name/);
      await settle(page);
      await unchanged(dialog, originalDialog);
      await unchanged(input, originalInput);
      await unchanged(confirm, originalButton);
      await screenshot(page, 'dialog', width);
      const hint = page.getByRole('button', { name: 'View Name error', exact: true });
      await hint.click();
      const details = page.getByRole('dialog', { name: 'Name error', exact: true });
      await expect(details).toBeVisible();
      await expect(details).toContainText('longtoken');
      await settle(page);
      const detailBounds = await bounds(details);
      expect(detailBounds.x).toBeGreaterThanOrEqual(0);
      expect(detailBounds.x + detailBounds.width).toBeLessThanOrEqual(width);
      expect(await details.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
      await unchanged(dialog, originalDialog);
      await unchanged(input, originalInput);
      await unchanged(confirm, originalButton);
      await screenshot(page, 'dialog-open', width);
      await page.keyboard.press('Escape');
      await expect(hint).toBeFocused();
      await expect(dialog).toBeVisible();
      await input.fill('林青');
      await expect(hint).toHaveCount(0);
      await unchanged(dialog, originalDialog);
      await unchanged(input, originalInput);
      await unchanged(confirm, originalButton);
      await noHorizontalOverflow(page);
      await input.press('Enter');
      await expect(dialog).toBeHidden();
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
