import { expect, test, type Locator, type Page } from '@playwright/test';

import { compileFixtureStyles, startStaticReactSpa, type StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';
import { expectContainedHorizontally, expectDisjoint } from '@daoyuan/config/testing/browser-geometry';
import { translate, type Locale, type LocalizedMessages, type MessageParameters } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';

import { messages as dashboardMessages } from '../src/authoring/ui/dashboard/messages';
import { messages as readmeMessages } from '../src/authoring/ui/editor/readme/messages';

let fixture: StaticReactSpa;
test.beforeAll(async () => {
  fixture = await startStaticReactSpa({
    directory: new URL('./fixtures/interaction-motion/', import.meta.url),
    conditions: ['cloudflare', 'style'],
    compiledStyles: await compileFixtureStyles(new URL('./fixtures/styles.css', import.meta.url)),
  });
});
test.afterAll(async () => { await fixture?.close(); });

function catalog<Key extends string>(messages: LocalizedMessages<Key>, locale: Locale = 'en') {
  return (key: Key, parameters?: MessageParameters) => translate(messages, locale, key, parameters);
}
const ui = catalog(uiMessages);
const dashboard = catalog(dashboardMessages);
const readme = catalog(readmeMessages);
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
const slot = '\0';
const startingWith = (message: string) => new RegExp(`^${escape(message.split(slot)[0]!)}`, 'u');

// The README view switch keeps its labels in a catalog private to @daoyuan/ui/markdown-view-tabs, and the
// dashboard spells MOD as a product name; the fixture owns the external update control and its texts.
const view = { source: 'Source', preview: 'Preview', split: 'Split' } as const;
const modType = 'MOD';
const replaceExternally = 'Replace README externally';
const readmeHeading = 'Motion fixture';
const readmeText = 'Keep this text';

/** The work titles on the dashboard, in reading order. */
function workTitles(page: Page) {
  return page.getByRole('heading', { level: 3, includeHidden: true });
}

/** The count a filter drawer's Show button promises. */
async function promisedCount(button: Locator) {
  return Number(/\d+/u.exec((await button.textContent()) ?? '')?.[0]);
}

async function expectAlphabetical(titles: Locator) {
  await expect.poll(async () => {
    const names = await titles.allTextContents();
    return names.length > 1 && names.join('\n') === [...names].sort((left, right) => left.localeCompare(right)).join('\n');
  }).toBe(true);
}

test.describe('mobile dashboard filters', () => {
  test.use({ isMobile: true, hasTouch: true });

  test('creation choices share the shell menu row height with enlarged text', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${fixture.origin}/?mobile-shell`);
    await page.addStyleTag({ content: 'html { font-size: 20px; }' });
    await page.getByRole('button', { name: ui('openSettings'), exact: true }).click();
    // The fixture's shell footer row.
    const settings = page.getByRole('menuitem', { name: 'Settings', exact: true });
    const reference = (await settings.boundingBox())!;
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: dashboard('dashboardcreateaction.newWork'), exact: true }).click();
    const choice = page.getByRole('menuitem', { name: dashboard('createOptions.quickCharacterUpload'), exact: true });
    expect((await choice.boundingBox())!.height).toBeCloseTo(reference.height, 1);
  });

  test('mobile dashboard keeps filters compact and preserves selections and focus', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${fixture.origin}/?mobile-shell`);
    const settings = page.getByRole('button', { name: ui('openSettings'), exact: true });
    const filtersItem = page.getByRole('menuitem', { name: ui('filters'), exact: true });
    await settings.click();
    const menu = page.getByRole('menu');
    await expect(filtersItem).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Settings', exact: true })).toBeVisible();
    // The filters stay in their drawer instead of crowding the menu.
    await expect(menu.getByText(dashboard('dashboardfiltermenu.publicationStatus'))).toHaveCount(0);
    await filtersItem.click();

    const drawer = page.getByRole('dialog', { name: dashboard('filtersAndSorting2'), exact: true });
    await expect(drawer).toBeVisible();
    await expect(menu).toHaveCount(0);
    const types = drawer.getByRole('group', { name: dashboard('dashboardfiltermenu.packageType'), exact: true });
    await expect(drawer).toBeFocused();
    const reset = drawer.getByRole('button', { name: dashboard('dashboardfiltermenu.resetConditions'), exact: true });
    const show = drawer.getByRole('button', { name: startingWith(dashboard('dashboardfiltermenu.showWorks', { count: slot })) });
    const byName = drawer.getByRole('button', { name: dashboard('sortCopy.byName'), exact: true });
    const allCount = await promisedCount(show);
    await expect(reset).toBeDisabled();
    const dlc = types.getByRole('button', { name: dashboard('dashboardpackagerow.officialDlc'), exact: true });
    await dlc.click();
    await expect(dlc).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => promisedCount(show)).toBeLessThan(allCount);
    await types.getByRole('button', { name: dashboard('typeCopy.allTypes'), exact: true }).click();

    const status = drawer.getByRole('combobox', { name: dashboard('dashboardfiltermenu.publicationStatus'), exact: true });
    const rejected = dashboard('dashboardStageCopy.rejected');
    await status.click();
    const statuses = page.getByRole('listbox');
    await expect(statuses.getByRole('option', { name: dashboard('dashboardfiltermenu.allStatuses'), exact: true })).toBeVisible();
    await statuses.getByRole('option', { name: rejected, exact: true }).click();
    await expect(status).toHaveText(rejected);
    await byName.click();
    const rejectedCount = await promisedCount(show);
    expect(rejectedCount).toBeLessThan(allCount);
    await show.click();
    await expect(drawer).toHaveCount(0);
    await expect(settings).toBeFocused();
    await expect(workTitles(page)).toHaveCount(rejectedCount);

    await settings.click();
    await filtersItem.click();
    await expect(status).toHaveText(rejected);
    await expect(byName).toHaveAttribute('aria-pressed', 'true');
    await reset.click();
    await expect(status).toHaveText(dashboard('dashboardfiltermenu.allStatuses'));
    await expect(reset).toBeDisabled();
    // Reset clears the filters but keeps the chosen order.
    await expect(byName).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => promisedCount(show)).toBe(allCount);
    await show.click();
    await expect(workTitles(page)).toHaveCount(allCount);
    await expectAlphabetical(workTitles(page));

    await settings.click();
    await filtersItem.click();
    await types.getByRole('button', { name: modType, exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await expect(settings).toBeFocused();
    await settings.click();
    await page.getByRole('menuitem', { name: dashboard('dashboardfiltermenu.resetConditions'), exact: true }).click();
    await expect(workTitles(page)).toHaveCount(allCount);
    await expectAlphabetical(workTitles(page));
  });

  test('mobile dashboard filters fit a short viewport with large Chinese text', async ({ page }) => {
    const zhUi = catalog(uiMessages, 'zh');
    const zhDashboard = catalog(dashboardMessages, 'zh');
    await page.setViewportSize({ width: 360, height: 568 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${fixture.origin}/?mobile-shell&locale=zh`);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '20px';
      document.documentElement.dataset.theme = 'light';
    });
    await page.getByRole('button', { name: zhUi('openSettings'), exact: true }).tap();
    await page.getByRole('menuitem', { name: zhUi('filters'), exact: true }).tap();
    const drawer = page.getByRole('dialog', { name: zhDashboard('filtersAndSorting2'), exact: true });
    await expect(drawer).toBeVisible();
    const results = drawer.getByRole('button', { name: startingWith(zhDashboard('dashboardfiltermenu.showWorks', { count: slot })) });
    await expect(results).toBeInViewport();
    const allCount = await promisedCount(results);
    const status = drawer.getByRole('combobox', { name: zhDashboard('dashboardfiltermenu.publicationStatus'), exact: true });
    await status.tap();
    await page.getByRole('option', { name: zhDashboard('dashboardStageCopy.removed'), exact: true }).tap();
    await expect(results).toBeInViewport();
    await expect.poll(() => promisedCount(results)).toBeLessThan(allCount);
    await drawer.getByRole('button', { name: zhDashboard('dashboardfiltermenu.resetConditions'), exact: true }).click();
    await expect.poll(() => promisedCount(results)).toBe(allCount);
    await results.click();
    await expect(workTitles(page)).toHaveCount(allCount);
  });
});

test('README adopts an external section update in the current view', async ({ page }) => {
  await page.goto(`${fixture.origin}/?readme&external-update`);
  const source = page.getByRole('textbox', { name: readme('readmeeditor.readmeMarkdownSource') });
  await expect(source).toContainText(readmeText);

  await page.getByRole('button', { name: replaceExternally }).click();

  await expect(source).toContainText('The editor adopted this value.');
});

test('README shows its section save failure after autosave', async ({ page }) => {
  test.setTimeout(30_000);
  await page.route('**/workshop/api/drafts/*/readme', async (route) => {
    await route.fulfill({
      status: 500,
      json: {
        schemaVersion: 1,
        error: { code: 'INTERNAL_ERROR', message: 'save failed' },
      },
    });
  });
  await page.goto(`${fixture.origin}/?readme`);

  await page.getByRole('textbox', { name: readme('readmeeditor.readmeMarkdownSource') }).fill('X'.repeat(55));

  await expect(page.getByRole('button', { name: ui('viewFeedback', { label: readme('readmeeditor.readmeSave'), tone: ui('error') }) }))
    .toBeVisible({ timeout: 15_000 });
});

test('desktop dashboard aligns mixed publication progress with the current status heading', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${fixture.origin}/?mixed-status`);

  const works = page.getByRole('region', { name: dashboard('authoringdashboard.works'), exact: true });
  const currentStatusHeading = page.getByText(dashboard('authoringdashboard.currentStatus'), { exact: true });
  const progress = (stage: string) => works.getByRole('list', {
    name: dashboard('dashboardstatusprogress.publicationProgress', { value1: stage }),
    exact: true,
  });
  const publishedProgress = progress(dashboard('published'));
  const draftProgress = progress(dashboard('dashboardStageCopy.draft'));
  await expect(publishedProgress).toBeVisible();
  await expect(draftProgress).toBeVisible();

  for (const width of [1440, 1152]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(currentStatusHeading).toBeVisible();
    const headingBounds = await currentStatusHeading.boundingBox();
    for (const progress of [publishedProgress, draftProgress]) {
      const progressBounds = await progress.boundingBox();
      expect(Math.abs(progressBounds!.x - headingBounds!.x)).toBeLessThan(2);
    }
    // The fixture's long stable version and its row's update time.
    const version = await works.getByText('v20260718.20260719.20260720', { exact: true }).boundingBox();
    const updated = await works.locator('time[datetime="2026-07-19T01:00:00.000Z"]').boundingBox();
    expect(version!.x + version!.width).toBeLessThan(updated!.x);
  }
});

test('a long published version keeps the read-only badge visible on narrow work cards', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto(`${fixture.origin}/?mobile-shell&mixed-status`);
  const version = page.getByText('v20260718.20260719.20260720', { exact: true });
  const readOnly = page.getByText(dashboard('readOnlyVersion'), { exact: true });
  await expect(version).toBeVisible();
  await expect(readOnly).toBeVisible();
  await expectDisjoint(version, readOnly);
});

test('narrow dashboards show both page buttons in full', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto(`${fixture.origin}/?mobile-shell&large-dashboard`);
  const pages = page.getByRole('navigation', { name: dashboard('authoringdashboard.workPages') });
  const next = pages.getByRole('button', { name: dashboard('authoringdashboard.nextPage') });
  await pages.scrollIntoViewIfNeeded();
  await expectContainedHorizontally(pages.getByRole('button', { name: dashboard('authoringdashboard.previousPage') }), pages);
  await expectContainedHorizontally(next, pages);
  await next.click();
  await expect(pages.getByText(dashboard('authoringdashboard.pageCount', { value1: 2, value2: 3 }))).toBeVisible();
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`dashboard keeps the latest filters and search focus (${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.goto(fixture.origin);
    // The filter menu is modal for accessibility while the visible results update behind it.
    // The fixture's three works, most recently updated first.
    const headings = workTitles(page);
    await expect(headings).toHaveText(['Zinnia', 'Aster', 'Birch']);
    await page.getByRole('button', { name: startingWith(dashboard('filtersAndSorting2')) }).click();
    await page.getByRole('menuitemradio', { name: dashboard('sortCopy.byName'), exact: true }).click();
    await expect(headings).toHaveText(['Aster', 'Birch', 'Zinnia']);
    await page.getByRole('menuitemradio', { name: dashboard('sortCopy.recentlyUpdated'), exact: true }).click();
    await expect(headings).toHaveText(['Zinnia', 'Aster', 'Birch']);
    await page.getByRole('menuitemradio', { name: dashboard('dashboardpackagerow.officialDlc'), exact: true }).click();
    await expect(headings).toHaveText(['Aster']);
    await page.getByRole('menuitemradio', { name: dashboard('typeCopy.allTypes'), exact: true }).click();
    await page.getByRole('menuitemradio', { name: dashboard('dashboardStageCopy.rejected'), exact: true }).click();
    await expect(headings).toHaveText(['Birch']);
    await page.getByRole('menuitemradio', { name: dashboard('dashboardfiltermenu.allStatuses'), exact: true }).click();
    await page.getByRole('menuitem', { name: dashboard('dashboardfiltermenu.done'), exact: true }).click();

    const search = page.getByRole('searchbox', { name: dashboard('authoringdashboard.searchWorks') });
    await search.fill('Zinnia');
    await search.fill('missing');
    await search.fill('Aster');
    await expect(search).toHaveValue('Aster');
    await expect(search).toBeFocused();
    await expect(headings).toHaveText(['Aster']);
    await search.fill('missing');
    await expect(page.getByText(dashboard('authoringdashboard.noMatchingWorks'), { exact: true })).toBeVisible();
    await page.getByRole('button', { name: dashboard('authoringdashboard.clearFilters'), exact: true }).click();
    await expect(headings).toHaveText(['Zinnia', 'Aster', 'Birch']);
    const dlc = page.getByRole('group', { name: dashboard('dashboardoverview.selectAStatisticToFilterYourWorks') })
      .getByRole('button', { name: new RegExp(escape(dashboard('dashboardpackagerow.officialDlc')), 'u') });
    await dlc.click();
    await expect(headings).toHaveText(['Aster']);
    await dlc.click();
    await expect(headings).toHaveText(['Zinnia', 'Aster', 'Birch']);
    await page.getByRole('button', { name: dashboard('dashboardpackageactions.moreActionsFor', { value1: 'Aster' }) }).click();
    await expect(page.getByRole('menuitem', { name: dashboard('dashboardpackageactions.deleteWork') })).toBeVisible();
  });

  test(`README keeps writing and saving across mode changes (${reducedMotion})`, async ({ page }) => {
    test.setTimeout(30_000);
    await page.emulateMedia({ reducedMotion });
    const saved: string[] = [];
    await page.route('**/workshop/api/drafts/*/readme', async (route) => {
      const request = route.request().postDataJSON() as { data: { expectedRevision: number; readme: string } };
      saved.push(request.data.readme);
      await route.fulfill({ json: { schemaVersion: 1, data: {
        draftId: '019f7920-0000-7000-8000-000000000001',
        revision: request.data.expectedRevision + 1,
        changed: true,
        payloadBytes: request.data.readme.length,
      } } });
    });
    await page.goto(`${fixture.origin}/?readme`);
    const source = page.getByRole('textbox', { name: readme('readmeeditor.readmeMarkdownSource') });
    await expect(source).toContainText(readmeText);
    await source.fill('# Updated text\n\nKeep editing responsive.');
    const views = page.getByRole('group', { name: readme('readmeeditor.readmeView') });
    await views.getByRole('button', { name: view.preview, exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Updated text' })).toBeVisible();
    await views.getByRole('button', { name: view.split, exact: true }).click();
    await expect(source).toContainText('Keep editing responsive.');
    await expect(page.getByRole('heading', { name: 'Updated text' })).toBeVisible();
    await views.getByRole('button', { name: view.source, exact: true }).click();
    await views.getByRole('button', { name: view.preview, exact: true }).click();
    await views.getByRole('button', { name: view.source, exact: true }).click();
    await expect(source).toContainText('Keep editing responsive.');
    await source.click();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type(' Final edit.');
    await expect(source).toBeFocused();
    await expect.poll(() => saved.at(-1), { timeout: 15_000 }).toContain('Final edit.');
  });

  test(`README accepts the latest mode before the first transition settles (${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    // The second press arrives at once, or after one painted frame while the first transition runs.
    for (const gap of ['none', 'one frame'] as const) {
      await page.goto(`${fixture.origin}/?readme`);
      const editor = page.getByRole('textbox', { name: readme('readmeeditor.readmeMarkdownSource') });
      await expect(editor).toContainText(readmeText);
      const content = await editor.textContent();
      const views = page.getByRole('group', { name: readme('readmeeditor.readmeView') });
      const preview = views.getByRole('button', { name: view.preview, exact: true });
      const source = views.getByRole('button', { name: view.source, exact: true });
      const previewBounds = await preview.boundingBox();
      const sourceBounds = await source.boundingBox();
      if (!previewBounds || !sourceBounds) throw new Error('README mode buttons have no visible bounds');
      // Raw input must reach the second button without waiting for the first mode to render.
      await page.mouse.click(previewBounds.x + previewBounds.width / 2, previewBounds.y + previewBounds.height / 2);
      if (gap === 'one frame') await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
      await page.mouse.click(sourceBounds.x + sourceBounds.width / 2, sourceBounds.y + sourceBounds.height / 2);
      await expect(source).toHaveAttribute('aria-pressed', 'true');
      await expect(source).toBeFocused();
      await expect(editor).toHaveText(content!);
      await expect(page.getByRole('heading', { name: readmeHeading })).toHaveCount(0);

      // Dispatched clicks also cover state ordering without pointer hit testing.
      await preview.dispatchEvent('click');
      await source.dispatchEvent('click');
      await expect(source).toHaveAttribute('aria-pressed', 'true');
      await expect(editor).toHaveText(content!);
      await expect(source).toBeFocused();
    }
  });
}

test('dashboard virtualizes the current server page across deep scroll and returns page navigation to the list', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto(`${fixture.origin}/?large-dashboard`);
  const first = page.getByRole('heading', { name: 'Large fixture work 001', exact: true });
  await expect(first).toBeInViewport();
  const pageCount = (current: number) => dashboard('authoringdashboard.pageCount', { value1: current, value2: 3 });
  await expect(page.getByText(pageCount(1))).toBeVisible();

  const nextPage = page.getByRole('button', { name: dashboard('authoringdashboard.nextPage'), exact: true });
  await nextPage.scrollIntoViewIfNeeded();
  await expect(page.getByRole('heading', { name: 'Large fixture work 040', exact: true })).toBeInViewport();
  await expect(first).toHaveCount(0);

  await nextPage.click();
  await expect(page.getByText(pageCount(2))).toBeVisible();
  const nextPageFirst = page.getByRole('heading', { name: 'Large fixture work 041', exact: true });
  await expect(nextPageFirst).toBeInViewport();
  await expect(nextPageFirst).toBeVisible();

  await nextPage.scrollIntoViewIfNeeded();
  await expect(page.getByRole('heading', { name: 'Large fixture work 080', exact: true })).toBeInViewport();
  await expect(nextPage).toBeEnabled();
});

test('mobile read-only README keeps source and preview available without View Transitions support', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => { Reflect.set(document, 'startViewTransition', undefined); });
  await page.goto(`${fixture.origin}/?readme&readonly`);
  const source = page.getByRole('textbox', { name: readme('readmeeditor.readmeMarkdownSource') });
  await expect(source).toHaveAttribute('aria-readonly', 'true');
  const views = page.getByRole('group', { name: readme('readmeeditor.readmeView') });
  await views.getByRole('button', { name: view.preview, exact: true }).click();
  await expect(page.getByRole('heading', { name: readmeHeading })).toBeVisible();
  await views.getByRole('button', { name: view.source, exact: true }).click();
  await expect(source).toContainText(readmeText);
});
