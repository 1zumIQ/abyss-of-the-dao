import { expect, test, type Page } from '@playwright/test';
import { uiMessages } from '@daoyuan/ui/messages';
import { messages as worldMapMessages } from '@daoyuan/world-map/ui/messages';
import { wikiGalleryState } from './fixtures/app-copy';
import { copy } from './fixtures/copy';

/** Turns the world map on, whatever its switch says in the environment under test. */
const offerWorldMap = (page: Page) => page.route('**/api/v1/world-map/visibility', (route) => route.fulfill({ status: 204 }));

const ui = copy(uiMessages);
const worldMap = copy(worldMapMessages);

test('restores gallery sorting from a direct URL and keeps the switch in sync', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/v53?sort=ranked');
  const options = page.getByRole('radio');
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(1);
  const selectedIndex = await options.evaluateAll((radios) => (
    radios.findIndex((radio) => radio.getAttribute('aria-checked') === 'true')
  ));
  const selectedSort = options.nth(selectedIndex);
  const otherSort = options.nth(selectedIndex === 0 ? 1 : 0);

  await otherSort.click();
  await expect(page).toHaveURL((url) => (
    url.pathname === '/v53' && url.searchParams.get('sort') !== 'ranked'
  ));
  await expect(otherSort).toBeChecked();
  await expect(selectedSort).not.toBeChecked();

  await selectedSort.click();
  await expect(page).toHaveURL(/\/v53\?sort=ranked$/u);
  await expect(selectedSort).toBeChecked();
  await expect(otherSort).not.toBeChecked();
});

test('filters a version by a place picked on the world map', async ({ page }) => {
  test.setTimeout(60_000);
  // CI has no graphics card. The map keeps still there, or it would be painted too slowly to click on a place.
  await page.setViewportSize({ width: 1280, height: 720 });
  await offerWorldMap(page);
  await page.goto('/v57');
  const map = page.getByRole('region', { name: wikiGalleryState('worldMap'), exact: true });
  await map.getByRole('button', { name: wikiGalleryState('openMap'), exact: true }).click();
  // The code that draws the map loads when it first opens.
  await expect(map.getByRole('button', { name: '中央神州', exact: true })).toBeVisible({ timeout: 20_000 });
  await map.getByRole('button', { name: worldMap('expand') }).click();
  // At full screen the whole world shows its small places too, not only its lands.
  await expect(map.getByRole('button', { name: '太阳神宫', exact: true })).toBeVisible();

  await map.getByRole('button', { name: '蜀山剑门', exact: true }).click();
  await expect(page).toHaveURL(/[?&]place=shushan(?:&|$)/u);
  await map.getByRole('article', { name: '蜀山剑门' }).getByRole('button', { name: worldMapMessages.en.show.split('{p0}')[0] }).click();
  await expect(map.getByRole('button', { name: wikiGalleryState('openMapAt', { p0: '蜀山剑门' }) })).toBeFocused();});

test('gives focus to the map on a phone, and back to the menu that led there', async ({ page }) => {
  test.setTimeout(60_000);
  await offerWorldMap(page);
  await page.goto('/v57');
  const trigger = page.getByRole('button', { name: ui('openSettings'), exact: true });
  await trigger.click();
  await page.getByRole('menuitem', { name: ui('filters'), exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: wikiGalleryState('worldMapHint') }).click();

  const map = page.getByRole('region', { name: wikiGalleryState('worldMap'), exact: true });
  // The code that draws the map loads when it first opens.
  await expect(map.getByRole('group', { name: worldMap('mapHelp') })).toBeFocused({ timeout: 20_000 });
  await map.getByRole('button', { name: worldMap('fold') }).click();
  await expect(trigger).toBeFocused();
});
