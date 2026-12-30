import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_VERSION_KEY } from '@daoyuan/content/versioning';
import { chrome, gallery, galleryState } from '@daoyuan/wiki/testing/messages';
import { uiMessages } from '@daoyuan/ui/messages';
import { messages as worldMapMessages } from '@daoyuan/world-map/ui/messages';
import { wikiGalleryState } from './fixtures/app-copy';
import { copy } from './fixtures/copy';

const ui = copy(uiMessages);
const worldMap = copy(worldMapMessages);

async function openRankedGallery(page: Page, url: string, name: string) {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(url);
  // The server shell already has a checked radio. Wait for the URL selection to replace it.
  await page.getByRole('radio', { name, checked: true }).waitFor();
  return page.getByRole('radio', { name });
}

test('restores gallery sorting from a direct URL and keeps the switch in sync', async ({ page }) => {
  const selectedSort = await openRankedGallery(page, '/v53?sort=ranked', wikiGalleryState('weeklyPopularitySorting'));
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(1);
  const otherSort = page.getByRole('radio', { name: wikiGalleryState('traditionalSorting') });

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

test('the rankings Back link restores the Chinese gallery search and sort', async ({ page }) => {
  test.setTimeout(90_000);
  const url = `/zh/${DEFAULT_VERSION_KEY}?sort=ranked&q=lin`;
  const ranked = await openRankedGallery(page, url, galleryState.zh.weeklyPopularitySorting);

  await page.getByRole('link', { name: chrome.zh.rankings, exact: true }).click();
  await page.getByRole('link', { name: chrome.zh.returnToCharacters, exact: true }).click();

  await expect(page).toHaveURL(url);
  await expect(ranked).toBeChecked();
  await expect(page.getByRole('searchbox', { name: gallery.zh.searchCharacters })).toHaveValue('lin');
});

/** Turns the world map on, whatever its switch says in the environment under test. */
const offerWorldMap = (page: Page) => page.route('**/api/v1/world-map/visibility', (route) => route.fulfill({ status: 204 }));

test.describe('at a desktop', () => {
  // With the pixels of a phone the processor would paint four times as many over a whole screen.
  test.use({ viewport: { width: 1280, height: 720 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 });

  test('filters a version by a place picked on the world map', async ({ page }) => {
    test.setTimeout(60_000);
    await offerWorldMap(page);
    await page.goto('/v57');
    const map = page.getByRole('region', { name: wikiGalleryState('worldMap'), exact: true });
    await map.getByRole('button', { name: wikiGalleryState('openMap'), exact: true }).click();
    // The map answers no press before its first picture is there. CI has no graphics card, and how long the processor takes to
    // compile and paint that is a matter of the machine, so only the test's own time limits it.
    await map.getByText(worldMap('opening')).waitFor({ state: 'hidden' });
    await map.getByRole('button', { name: worldMap('expand') }).click();
    // At full screen the whole world shows its small places too, not only its lands.
    await expect(map.getByRole('button', { name: '太阳神宫', exact: true })).toBeVisible();

    await map.getByRole('button', { name: '蜀山剑门', exact: true }).click();
    await expect(page).toHaveURL(/[?&]place=shushan(?:&|$)/u);
    await map.getByRole('article', { name: '蜀山剑门' }).getByRole('button', { name: worldMapMessages.en.show.split('{p0}')[0] }).click();
    await expect(map.getByRole('button', { name: wikiGalleryState('openMapAt', { p0: '蜀山剑门' }) })).toBeFocused();
  });
});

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
