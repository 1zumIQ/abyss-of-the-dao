import { expect, test } from '@playwright/test';
import { compileFixtureStyles, startStaticReactSpa, type StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';
import { bounds, expectAligned } from '@daoyuan/config/testing/browser-geometry';
import { translate } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';

import { workshopPackageTagLabel } from '@daoyuan/release-presentation/domain/package-tags';
import { registryMessages } from '../src/messages/index';

let fixture: StaticReactSpa;
test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });
test.beforeAll(async () => {
  fixture = await startStaticReactSpa({
    directory: new URL('./fixtures/mobile-filters/', import.meta.url),
    conditions: ['cloudflare', 'style'],
    compiledStyles: await compileFixtureStyles(new URL('./styles.css', import.meta.url)),
  });
});
test.afterAll(async () => { await fixture?.close(); });

const t = (key: keyof typeof registryMessages.en) => translate(registryMessages, 'en', key);

test('directory filters keep multiple choices open and follow URL state', async ({ page }) => {
  await page.goto(fixture.origin);
  const menuTrigger = page.getByRole('button', { name: translate(uiMessages, 'en', 'openSettings'), exact: true });
  const filtersName = t('public_directory_filters');
  const mod = t('community_mod');
  const character = workshopPackageTagLabel('character', 'en');
  await menuTrigger.tap();
  await page.getByRole('menuitem', { name: translate(uiMessages, 'en', 'filters'), exact: true }).tap();
  const sheet = page.getByRole('dialog', { name: filtersName, exact: true });
  await expect(sheet).toBeVisible();
  // The sheet spans the screen from edge to edge.
  const frame = await page.evaluate(() => ({
    x: 0, y: 0, width: document.documentElement.clientWidth, height: document.documentElement.clientHeight,
  }));
  const sheetBox = await bounds(sheet);
  expectAligned(sheetBox, frame, 'left');
  expectAligned(sheetBox, frame, 'right');
  await sheet.getByRole('radio', { name: mod, exact: true }).tap();
  await sheet.getByRole('radio', { name: character, exact: true }).tap();
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: t('view_results'), exact: true }).tap();
  await expect(sheet).toHaveCount(0);
  await expect(menuTrigger).toBeFocused();
  await expect.poll(() => new URL(page.url()).searchParams.get('type')).toBe('mod');
  await expect.poll(() => new URL(page.url()).searchParams.get('tag')).toBe('character');
  await menuTrigger.tap();
  await page.getByRole('menuitem', { name: translate(uiMessages, 'en', 'filters'), exact: true }).tap();
  await expect(sheet.getByRole('radio', { name: mod, exact: true })).toBeChecked();
  await expect(sheet.getByRole('radio', { name: character, exact: true })).toBeChecked();
  await sheet.getByRole('button', { name: t('clear_filters'), exact: true }).tap();
  await expect(page).toHaveURL(fixture.origin + '/');
  await expect(sheet.getByRole('radio', { name: t('all_types'), exact: true })).toBeChecked();
  await expect(sheet.getByRole('radio', { name: t('all_themes'), exact: true })).toBeChecked();
});
