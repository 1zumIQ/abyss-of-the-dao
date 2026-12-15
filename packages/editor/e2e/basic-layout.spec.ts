import { expect, test } from '@playwright/test';
import { WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH } from '@daoyuan/domain/mod-content/primitives';
import { messages } from '../src/authoring/ui/editor/basic/messages';

import { startEntryLayoutFixture } from './fixtures/entry-layout/server';
import type { StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';

let fixture: StaticReactSpa;
test.beforeAll(async () => {
  fixture = await startEntryLayoutFixture();
});
test.afterAll(async () => { await fixture?.close(); });

const cases = [
  [320, false],
  [320, true],
  [390, false],
  [768, false],
  [768, true],
  [1440, false],
  [1440, true],
] as const;

for (const [width, cover] of cases) {
  test(`basic information layout at ${width}px ${cover ? 'with' : 'without'} a cover`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(`${fixture.origin}/workshop/drafts/layout/basic${cover ? '?cover' : ''}`);
    await expect(page.getByRole('heading', { name: 'Basic info', exact: true })).toBeVisible();
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((image) => image.complete
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            image.addEventListener('load', () => resolve(), { once: true });
            image.addEventListener('error', () => resolve(), { once: true });
          })));
    });
    await expect(page.getByText(/Selected\s+0 \/ 5/u)).toBeVisible();
    const coverBox = await page.getByRole('region', { name: 'Cover', exact: true }).boundingBox();
    for (const name of cover ? ['Remove', 'Upload'] : ['Upload']) {
      const buttonBox = await page.getByRole('button', { name, exact: true }).boundingBox();
      expect(buttonBox!.x).toBeGreaterThanOrEqual(coverBox!.x);
      expect(buttonBox!.x + buttonBox!.width).toBeLessThanOrEqual(coverBox!.x + coverBox!.width);
    }
    if (cover) {
      const removeBox = await page.getByRole('button', { name: 'Remove', exact: true }).boundingBox();
      const uploadBox = await page.getByRole('button', { name: 'Upload', exact: true }).boundingBox();
      expect(Math.abs(removeBox!.height - uploadBox!.height)).toBeLessThan(1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`${width}-${cover ? 'cover' : 'empty'}.png`),
      fullPage: true,
    });
    if (!cover && (width === 390 || width === 1440)) {
      await page.getByRole('button', { name: 'Upload', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Upload cover', exact: true });
      await expect(dialog.getByRole('button', { name: 'Select image', exact: true })).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Upload', exact: true })).toBeDisabled();
      await page.evaluate(async () => {
        await Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined)));
      });
      await dialog.screenshot({ path: test.info().outputPath(`${width}-upload-dialog.png`) });
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    }
  });
}

test('undoing a clipped IME replacement autosaves the original summary', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Native IME composition requires the Chromium DevTools Protocol.');
  await page.goto(`${fixture.origin}/workshop/drafts/layout/basic`);
  const summary = page.getByRole('textbox', { name: messages.en['basicinformationform.shortDescription'] });
  const original = '𠮷'.repeat(WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH - 5) + '走进山中。';
  const session = await page.context().newCDPSession(page);
  const writes: string[] = [];
  await page.route('**/workshop/api/drafts/*/basic', async (route) => {
    const { data } = route.request().postDataJSON() as { data: { expectedRevision: number; summary: string } };
    writes.push(data.summary);
    await route.fulfill({ json: { schemaVersion: 1, data: {
      draftId: '019f7920-0000-7000-8000-000000000001',
      revision: data.expectedRevision + 1,
      changed: true,
      payloadBytes: new TextEncoder().encode(data.summary).length,
    } } });
  });
  await summary.fill(original);
  await summary.evaluate((field: HTMLTextAreaElement) => {
    const start = field.value.indexOf('山');
    field.setSelectionRange(start, start + 1);
  });
  await session.send('Input.imeSetComposition', { text: 'linhai', selectionStart: 6, selectionEnd: 6 });
  await session.send('Input.insertText', { text: '林海' });
  await expect(summary).toHaveValue(original.replace('山', '林'));
  await summary.press('ControlOrMeta+z');
  await expect(summary).toHaveValue(original);
  await expect.poll(() => writes, { timeout: 15_000 }).toEqual([original]);
});
