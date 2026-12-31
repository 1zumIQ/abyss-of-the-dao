import { expect, test, type Page } from '@playwright/test';
import { compileFixtureStyles, startStaticReactSpa, type StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';
import { expectContainedHorizontally, expectNoPageOverflow } from '@daoyuan/config/testing/browser-geometry';
import { LORE_CATEGORIES } from '@daoyuan/content/lore/domain';
import { WIKI_ENTRY_TEXT_LIMITS } from '@daoyuan/content/wiki-dataset/entry-content';
import { uiMessages } from '@daoyuan/ui/messages';
import { wikiGalleryState, wikiLore } from './fixtures/app-copy';
import { copy } from './fixtures/copy';

let fixture: StaticReactSpa;
test.beforeAll(async () => {
  fixture = await startStaticReactSpa({
    directory: new URL('../apps/wiki/tooling/testing/browser-fixtures/mobile-filters/', import.meta.url),
    conditions: ['cloudflare', 'style'],
    compiledStyles: await compileFixtureStyles(new URL('../apps/wiki/src/app/globals.css', import.meta.url)),
  });
});
test.afterAll(async () => { await fixture?.close(); });

const ui = copy(uiMessages);
async function openFilters(page: Page) {
  const trigger = page.getByRole('button', { name: ui('openSettings'), exact: true });
  await trigger.tap();
  await page.getByRole('menuitem', { name: ui('filters'), exact: true }).tap();
  return trigger;
}

test('gallery facets retain touch selections across tabs and restore focus on completion', async ({ page }) => {
  await page.goto(fixture.origin);
  const trigger = await openFilters(page);
  const sheet = page.getByRole('dialog', { name: wikiGalleryState('characterFilters'), exact: true });
  await sheet.getByRole('tab', { name: wikiGalleryState('affiliation'), exact: true }).tap();
  const search = sheet.getByRole('searchbox', { name: wikiGalleryState('searchFactions'), exact: true });
  await search.fill('广寒宫');
  await sheet.getByRole('button', { name: '广寒宫', exact: true }).tap();
  await expect(search).toHaveValue('广寒宫');
  await sheet.getByRole('tab', { name: wikiGalleryState('realm'), exact: true }).tap();
  await sheet.getByRole('tab', { name: wikiGalleryState('affiliation'), exact: true }).tap();
  await expect(sheet.getByRole('button', { name: '广寒宫', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await sheet.getByRole('button', { name: wikiGalleryState('done'), exact: true }).tap();
  await expect(sheet).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('gallery filters span a narrow viewport and keep completion reachable with larger text', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(fixture.origin);
  await page.evaluate(() => { document.documentElement.style.fontSize = '20px'; document.documentElement.dataset.theme = 'light'; });
  await expectNoPageOverflow(page);
  await openFilters(page);
  const sheet = page.getByRole('dialog', { name: wikiGalleryState('characterFilters'), exact: true });
  await expect(sheet).toBeVisible();
  const bounds = await sheet.boundingBox();
  expect(bounds!.x).toBeCloseTo(0);
  expect(bounds!.width).toBeCloseTo(page.viewportSize()!.width);
  await sheet.getByRole('tab', { name: wikiGalleryState('affiliation'), exact: true }).tap();
  const done = sheet.getByRole('button', { name: wikiGalleryState('done'), exact: true });
  await expect(done).toBeInViewport();
  await done.tap();
  await expect(sheet).toHaveCount(0);
});

test('lore directory searches many categories and opens an entry from its own pane', async ({ page }) => {
  await page.goto(`${fixture.origin}/?view=lore`);
  await openFilters(page);
  const sheet = page.getByRole('dialog', { name: wikiLore('loreDirectory'), exact: true });
  await expect(sheet.getByRole('navigation', { name: wikiLore('loreCategories') }).getByRole('button')).toHaveCount(LORE_CATEGORIES.length);
  await sheet.getByRole('button', { name: /其它底层机制/ }).tap();
  const search = sheet.getByRole('searchbox', { name: wikiLore('findInDirectory'), exact: true });
  await search.fill('Moon');
  const entry = sheet.getByRole('link', { name: '其它底层机制 · Moon 20', exact: true });
  await expect(entry).toBeVisible();
  await expect(sheet.getByRole('button', { name: wikiLore('done'), exact: true })).toBeInViewport();
  await entry.tap();
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/v53\/lore\//);
});

test('a long Workshop lore category keeps both directory controls in their panes', async ({ page }) => {
  const category = 'W'.repeat(WIKI_ENTRY_TEXT_LIMITS.name);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(`${fixture.origin}/?view=lore&workshopCategory=${category}`);
  await openFilters(page);
  const categories = page.getByRole('navigation', { name: wikiLore('loreCategories'), exact: true });
  const entries = page.getByRole('navigation', { name: category, exact: true });
  await expectContainedHorizontally(categories.getByRole('button', { name: category, exact: true }), categories);
  await expectContainedHorizontally(entries.getByRole('link', { name: wikiLore('viewCategory') }), entries);
});
