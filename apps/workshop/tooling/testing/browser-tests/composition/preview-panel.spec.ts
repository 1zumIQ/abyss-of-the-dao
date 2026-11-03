import { expect, test, type Locator, type Page } from '@playwright/test';

import {
  compileFixtureStyles,
  startStaticReactSpa,
  type StaticReactSpa,
} from '@daoyuan/config/testing/browser-fixture';

let fixture: StaticReactSpa;

test.beforeAll(async () => {
  test.setTimeout(90_000);
  const stylesheet = new URL('../../../../src/app/globals.css', import.meta.url);
  fixture = await startStaticReactSpa({
    directory: new URL('../../browser-fixtures/preview-panel/', import.meta.url),
    conditions: ['cloudflare', 'style'],
    compiledStyles: await compileFixtureStyles(stylesheet),
  });
});

test.afterAll(async () => { await fixture?.close(); });

async function scrollToPageEnd(page: Page) {
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
}

async function scrollAbovePreview(page: Page, target: Locator) {
  const [content, header, preview] = await Promise.all([
    target.boundingBox(),
    page.getByRole('banner', { name: 'Workshop navigation' }).boundingBox(),
    page.getByRole('region', { name: 'Preview', exact: true }).boundingBox(),
  ]);
  if (!content || !header || !preview) throw new Error('Release reading surfaces are unavailable');
  expect(preview.y - header.y - header.height).toBeGreaterThanOrEqual(content.height);
  // Scroll the page as a reader would: browser scrollIntoView does not account for overlapping chrome.
  const readingCenter = (header.y + header.height + preview.y - content.height) / 2;
  await page.evaluate((delta) => window.scrollBy({ top: delta, behavior: 'instant' }), content.y - readingCenter);
  const visible = await target.boundingBox();
  if (!visible) throw new Error('Release content is unavailable after scrolling');
  expect(visible.y).toBeGreaterThanOrEqual(header.y + header.height);
  expect(visible.y + visible.height).toBeLessThanOrEqual(preview.y);
}

async function expandPreview(page: Page) {
  const expand = page.getByRole('button', { name: 'Expand preview', exact: true });
  if (await expand.isVisible()) await expand.click();
  await expect(page.getByRole('button', { name: 'Collapse preview', exact: true })).toBeVisible();
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 1024, height: 800 },
  { width: 800, height: 800 },
  { width: 2724, height: 1712 },
]) {
  test(`release content remains reachable around the preview at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${fixture.origin}/?expanded=false`);
    await expect(page.getByRole('button', { name: /^Character 80\b/ })).toBeVisible();

    for (const expanded of [false, true]) {
      await test.step(expanded ? 'Expanded preview' : 'Collapsed preview', async () => {
        if (expanded) await expandPreview(page);
        const next = page.getByRole('button', { name: 'Next page', exact: true });
        await scrollToPageEnd(page);
        await next.click();
        await expect(page.getByRole('button', { name: /^Character 90\b/ })).toBeVisible();
        await expect(next).toBeDisabled();

        const previous = page.getByRole('button', { name: 'Previous page', exact: true });
        if (expanded) await expandPreview(page);
        await scrollToPageEnd(page);
        await page.getByRole('button', { name: /^Character 90\b/ }).focus();
        await page.keyboard.press('Tab');
        await expect(previous).toBeFocused();
        await expect(previous).toBeInViewport();
        await previous.click({ trial: true });
        await page.keyboard.press('Enter');
        await expect(page.getByRole('button', { name: /^Character 80\b/ })).toBeVisible();
        await expect(previous).toBeDisabled();

        if (expanded) await expandPreview(page);
        await scrollToPageEnd(page);
        const relations = page.getByRole('region', { name: 'Dependencies and conflicts', exact: true });
        for (const name of ['daoyuan.dependency_8', 'daoyuan.conflict_8']) {
          const relation = relations.getByText(name, { exact: true });
          await scrollAbovePreview(page, relation);
          await expect(relation).toBeInViewport({ ratio: 1 });
          await relation.click({ trial: true });
        }
      });
    }
  });
}

test('desktop toasts sit above the collapsed preview and leave its actions reachable', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${fixture.origin}/?expanded=false`);
  await scrollToPageEnd(page);
  await page.getByRole('button', { name: 'Show preview notification', exact: true }).click();

  const preview = page.getByRole('region', { name: 'Preview', exact: true });
  const notifications = page.getByRole('region', { name: 'Notifications', exact: true });
  const options = { name: 'Preview notification', exact: true, includeHidden: true } as const;
  const toast = notifications.getByRole('dialog', options).or(notifications.getByRole('alertdialog', options));
  await expect(toast).toBeVisible();
  await expect.poll(async () => {
    const [previewBox, toastBox] = await Promise.all([preview.boundingBox(), toast.boundingBox()]);
    if (!previewBox || !toastBox) return null;
    return previewBox.y - toastBox.y - toastBox.height;
  }).toBeGreaterThanOrEqual(12);
  await page.getByRole('button', { name: 'Expand preview', exact: true }).click({ trial: true });
});

// The fixture button mirrors a padded image control. The real gallery thumb fills its button and its
// image is natively draggable, so this gesture is only reachable there through padded variants.
test.describe('touch preview', () => {
  test.use({ hasTouch: true, viewport: { width: 1024, height: 800 } });

  test('an outside tap pages the release before dismissing the expanded preview', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(fixture.origin);
    await expect(page.getByRole('button', { name: /^Character 80\b/ })).toBeVisible();
    await scrollToPageEnd(page);
    await page.getByRole('button', { name: 'Next page', exact: true }).tap();
    await expect(page.getByRole('button', { name: /^Character 90\b/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Expand preview', exact: true })).toBeVisible();
  });
});
