import { expect, test, type Locator, type Page } from '@playwright/test';

import {
  compileFixtureStyles,
  startStaticReactSpa,
  type StaticReactSpa,
} from '@daoyuan/config/testing/browser-fixture';
import { bounds, expectAbove, expectContained } from '@daoyuan/config/testing/browser-geometry';
import { translate } from '@daoyuan/i18n/core';
import { localPreviewMessages as previewerMessages } from '@daoyuan/previewer/ui/messages';
import { registryMessages } from '@daoyuan/registry/messages';
import { uiMessages } from '@daoyuan/ui/messages';
import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';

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

const previewName = translate(previewerMessages, 'en', 'preview');
const expandName = translate(previewerMessages, 'en', 'expand_preview');
const collapseName = translate(previewerMessages, 'en', 'collapse_preview');
const nextPageName = translate(workshopShellMessages, 'en', 'pagerlabels.nextPage');
const previousPageName = translate(workshopShellMessages, 'en', 'pagerlabels.previousPage');
// The fixture's own header and toast trigger.
const headerName = 'Workshop navigation';
const toastName = 'Preview notification';

/** The entry buttons of the release page currently shown. */
function entryButtons(page: Page) {
  return page.getByRole('region', { name: translate(registryMessages, 'en', 'entries'), exact: true })
    .getByRole('listitem')
    .getByRole('button');
}

/** The name of the current page's first entry, which tells the pages apart. */
async function pageStart(page: Page) {
  await expect(entryButtons(page).first()).toBeVisible();
  return (await entryButtons(page).first().textContent())?.trim();
}

async function scrollToPageEnd(page: Page) {
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
}

async function scrollAbovePreview(page: Page, target: Locator) {
  const [content, header, preview] = await Promise.all([
    bounds(target),
    bounds(page.getByRole('banner', { name: headerName })),
    bounds(page.getByRole('region', { name: previewName, exact: true })),
  ]);
  expect(preview.y - header.y - header.height, 'the gap between header and preview holds the content')
    .toBeGreaterThanOrEqual(content.height);
  // Scroll the page as a reader would: browser scrollIntoView does not account for overlapping chrome.
  const readingCenter = (header.y + header.height + preview.y - content.height) / 2;
  await page.evaluate((delta) => window.scrollBy({ top: delta, behavior: 'instant' }), content.y - readingCenter);
  const visible = await bounds(target);
  expectAbove(await bounds(page.getByRole('banner', { name: headerName })), visible);
  expectAbove(visible, await bounds(page.getByRole('region', { name: previewName, exact: true })));
}

async function expandPreview(page: Page) {
  const expand = page.getByRole('button', { name: expandName, exact: true });
  const collapse = page.getByRole('button', { name: collapseName, exact: true });
  // Paging may collapse the preview; expand it again whichever state it was left in.
  await expect(expand.or(collapse)).toBeVisible();
  if (await expand.isVisible()) await expand.click();
  await expect(collapse).toBeVisible();
}

// A narrow desktop, common laptop and desktop sizes, and a large high-density display.
for (const viewport of [
  { width: 800, height: 800 },
  { width: 1280, height: 800 },
  { width: 2724, height: 1712 },
]) {
  test(`release content remains reachable around the preview at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${fixture.origin}/?expanded=false`);
    const firstPage = await pageStart(page);

    for (const expanded of [false, true]) {
      await test.step(expanded ? 'Expanded preview' : 'Collapsed preview', async () => {
        if (expanded) await expandPreview(page);
        const next = page.getByRole('button', { name: nextPageName, exact: true });
        await scrollToPageEnd(page);
        await next.click();
        await expect.poll(() => pageStart(page)).not.toBe(firstPage);
        await expect(next).toBeDisabled();

        const previous = page.getByRole('button', { name: previousPageName, exact: true });
        if (expanded) await expandPreview(page);
        await scrollToPageEnd(page);
        await entryButtons(page).last().focus();
        await page.keyboard.press('Tab');
        await expect(previous).toBeFocused();
        await expect(previous).toBeInViewport();
        await previous.click({ trial: true });
        await page.keyboard.press('Enter');
        await expect.poll(() => pageStart(page)).toBe(firstPage);
        await expect(previous).toBeDisabled();

        if (expanded) await expandPreview(page);
        await scrollToPageEnd(page);
        const relations = page.getByRole('region', {
          name: translate(registryMessages, 'en', 'dependencies_and_conflicts'),
          exact: true,
        });
        // Every dependency and conflict, down to the last row on the page.
        const terms = relations.getByRole('term');
        await expect(terms).not.toHaveCount(0);
        for (const relation of await terms.all()) {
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

  const preview = page.getByRole('region', { name: previewName, exact: true });
  const notifications = page.getByRole('region', { name: translate(uiMessages, 'en', 'notifications'), exact: true });
  const options = { name: toastName, exact: true, includeHidden: true } as const;
  const toast = notifications.getByRole('dialog', options).or(notifications.getByRole('alertdialog', options));
  await expect(toast).toBeVisible();
  await expect(async () => {
    const toastBox = await bounds(toast);
    const previewBox = await bounds(preview);
    expect(toastBox.y + toastBox.height, 'the toast clears the preview').toBeLessThan(previewBox.y);
    await expectContained(toastBox, await page.evaluate(() => ({
      x: 0, y: 0, width: document.documentElement.clientWidth, height: document.documentElement.clientHeight,
    })));
  }).toPass();
  await page.getByRole('button', { name: expandName, exact: true }).click({ trial: true });
});

// The fixture button mirrors a padded image control. The real gallery thumb fills its button and its
// image is natively draggable, so this gesture is only reachable there through padded variants.
test.describe('touch preview', () => {
  test.use({ hasTouch: true, viewport: { width: 1024, height: 800 } });

  test('an outside tap pages the release before dismissing the expanded preview', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(fixture.origin);
    const firstPage = await pageStart(page);
    await scrollToPageEnd(page);
    await page.getByRole('button', { name: nextPageName, exact: true }).tap();
    await expect.poll(() => pageStart(page)).not.toBe(firstPage);
    await expect(page.getByRole('button', { name: expandName, exact: true })).toBeVisible();
  });
});
