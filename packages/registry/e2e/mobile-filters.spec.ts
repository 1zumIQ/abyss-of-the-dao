import { expect, test } from '@playwright/test';
import { compileFixtureStyles, startStaticReactSpa, type StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';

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

test('directory filters keep multiple choices open and follow URL state', async ({ page }) => {
  await page.goto(fixture.origin);
  const menuTrigger = page.getByRole('button', { name: 'Open filters and settings', exact: true });
  await menuTrigger.tap();
  await page.getByRole('menuitem', { name: 'Filters', exact: true }).tap();
  const sheet = page.getByRole('dialog', { name: 'Public directory filters', exact: true });
  await expect(sheet).toBeVisible();
  const bounds = await sheet.boundingBox();
  expect(bounds!.x).toBeCloseTo(0);
  expect(bounds!.width).toBeCloseTo(390);
  await sheet.getByRole('radio', { name: 'Community MOD', exact: true }).tap();
  await sheet.getByRole('radio', { name: 'Character', exact: true }).tap();
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: 'View results', exact: true }).tap();
  await expect(sheet).toHaveCount(0);
  await expect(menuTrigger).toBeFocused();
  await expect.poll(() => new URL(page.url()).searchParams.get('type')).toBe('mod');
  await expect.poll(() => new URL(page.url()).searchParams.get('tag')).toBe('character');
  await menuTrigger.tap();
  await page.getByRole('menuitem', { name: 'Filters', exact: true }).tap();
  await expect(sheet.getByRole('radio', { name: 'Community MOD', exact: true })).toBeChecked();
  await expect(sheet.getByRole('radio', { name: 'Character', exact: true })).toBeChecked();
  await sheet.getByRole('button', { name: 'Clear filters', exact: true }).tap();
  await expect(page).toHaveURL(fixture.origin + '/');
  await expect(sheet.getByRole('radio', { name: 'All types', exact: true })).toBeChecked();
  await expect(sheet.getByRole('radio', { name: 'All themes', exact: true })).toBeChecked();
});
