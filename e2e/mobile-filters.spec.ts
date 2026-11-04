import { expect, test } from '@playwright/test';
import { compileFixtureStyles, startStaticReactSpa, type StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';

let fixture: StaticReactSpa;
test.beforeAll(async () => {
  const directory = new URL('../apps/wiki/tooling/testing/browser-fixtures/mobile-filters/', import.meta.url);
  fixture = await startStaticReactSpa({ directory, conditions: ['cloudflare', 'style'], compiledStyles: await compileFixtureStyles(new URL('../apps/wiki/tooling/testing/browser-fixtures/mobile-filters/styles.css', import.meta.url)) });
});
test.afterAll(async () => { await fixture?.close(); });

test('gallery facets retain touch selections across tabs and restore focus on completion', async ({ page }) => {
  await page.goto(fixture.origin);
  const trigger = page.getByRole('button', { name: 'Open filters and settings', exact: true });
  await trigger.tap();
  await page.getByRole('menuitem', { name: 'Filters', exact: true }).tap();
  const sheet = page.getByRole('dialog', { name: 'Character filters', exact: true });
  await expect(sheet).toBeVisible();
  const bounds = await sheet.boundingBox();
  expect(bounds!.x).toBeCloseTo(0);
  expect(bounds!.width).toBeCloseTo(390);
  await sheet.getByRole('tab', { name: 'Sect / faction', exact: true }).tap();
  const search = sheet.getByRole('searchbox', { name: 'Find a sect or faction', exact: true });
  await search.fill('广寒宫');
  await sheet.getByRole('button', { name: '广寒宫', exact: true }).tap();
  await expect(search).toHaveValue('广寒宫');
  await sheet.getByRole('tab', { name: 'Realm', exact: true }).tap();
  await sheet.getByRole('tab', { name: 'Sect / faction', exact: true }).tap();
  await expect(sheet.getByRole('button', { name: '广寒宫', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await sheet.getByRole('button', { name: 'Done', exact: true }).tap();
  await expect(sheet).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('gallery filters span a narrow viewport and keep completion reachable with larger text', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(fixture.origin);
  await page.evaluate(() => { document.documentElement.style.fontSize = '20px'; document.documentElement.dataset.theme = 'light'; });
  await page.getByRole('button', { name: 'Open filters and settings', exact: true }).tap();
  await page.getByRole('menuitem', { name: 'Filters', exact: true }).tap();
  const sheet = page.getByRole('dialog', { name: 'Character filters', exact: true });
  await expect(sheet).toBeVisible();
  const bounds = await sheet.boundingBox();
  expect(bounds!.x).toBeCloseTo(0);
  expect(bounds!.width).toBeCloseTo(320);
  await sheet.getByRole('tab', { name: 'Sect / faction', exact: true }).tap();
  const done = sheet.getByRole('button', { name: 'Done', exact: true });
  await expect(done).toBeInViewport();
  await done.tap();
  await expect(sheet).toHaveCount(0);
});

test('lore directory searches many categories and opens an entry from its own pane', async ({ page }) => {
  await page.goto(`${fixture.origin}/?view=lore`);
  const trigger = page.getByRole('button', { name: 'Open filters and settings', exact: true });
  await trigger.tap();
  await page.getByRole('menuitem', { name: 'Filters', exact: true }).tap();
  const sheet = page.getByRole('dialog', { name: 'Lore directory', exact: true });
  await expect(sheet.getByRole('navigation', { name: 'Lore categories' }).getByRole('button')).toHaveCount(16);
  await sheet.getByRole('button', { name: /其它底层机制/ }).tap();
  const search = sheet.getByRole('searchbox', { name: 'Find a category or entry', exact: true });
  await search.fill('Moon');
  const entry = sheet.getByRole('link', { name: '其它底层机制 · Moon 20', exact: true });
  await expect(entry).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Done', exact: true })).toBeInViewport();
  await entry.tap();
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/v53\/lore\//);
});
