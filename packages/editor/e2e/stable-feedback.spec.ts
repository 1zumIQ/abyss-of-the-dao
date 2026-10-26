import { mkdir } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { startStableFeedbackFixture } from './fixtures/stable-feedback/server';

let server: Awaited<ReturnType<typeof startStableFeedbackFixture>>;
const evidence = '/tmp/daoyuan-editor-stable-feedback';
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
      await help.focus();
      await expect(page.getByRole('tooltip')).toContainText("Work title:");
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
        await help.focus();
        await expect(page.getByRole('tooltip')).toContainText(value);
        const details = page.getByRole('tooltip');
        await expect(details).toContainText(value);
        await settle(page);
        await screenshot(page, `help-long-${kind}`, width);
        await unchanged(input, originalInput);
        await unchanged(submit, originalButton);
        await noHorizontalOverflow(page);
        await page.keyboard.press('Escape');
        await expect(help).toBeFocused();
      });
    }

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

  });
}
