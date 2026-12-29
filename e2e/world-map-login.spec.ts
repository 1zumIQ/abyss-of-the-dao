import { expect, test, type Locator, type Page } from '@playwright/test';
import { messages as worldMapMessages } from '@daoyuan/world-map/ui/messages';
import { wikiGalleryState } from './fixtures/app-copy';
import { copy } from './fixtures/copy';

const worldMap = copy(worldMapMessages);

test.use({ launchOptions: { args: ['--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])] } });

const middleOf = async (element: Locator) => {
  const box = await element.boundingBox();
  if (!box) throw new Error('The map is not there');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
/** Moves the map and waits until it rests: only then does it bring its buttons to where it shows what they stand for. */
async function moveMap(rift: Locator, move: () => Promise<void>) {
  const before = JSON.stringify(await middleOf(rift));
  await move();
  let last = before;
  await expect.poll(async () => {
    const now = JSON.stringify(await middleOf(rift));
    const rests = now !== before && now === last;
    last = now;
    return rests;
  }, { message: 'The map comes to rest elsewhere', intervals: [500] }).toBe(true);
}

/** A reader comes to the rift in the wall of heaven with the arrow keys and the zoom of the map, from as far away as that goes. */
async function findRift(page: Page) {
  const stage = page.getByRole('group', { name: worldMap('mapHelp') });
  const [zoomIn, zoomOut] = [page.getByRole('button', { name: worldMap('zoomIn') }), page.getByRole('button', { name: worldMap('zoomOut') })];
  // The rift has a button of its own for the keyboard, which the map keeps where it shows it.
  const rift = page.getByRole('button', { name: worldMap('rift'), includeHidden: true });
  await moveMap(rift, async () => { for (let step = 0; step < 9; step += 1) await zoomOut.click(); });
  for (let step = 0; step < 7; step += 1) {
    const [at, middle] = await Promise.all([rift, stage].map(middleOf));
    const [across, down] = [Math.round((middle.x - at.x) / 90), Math.round((middle.y - at.y) / 90)];
    const closer = step < 4;
    if (across === 0 && down === 0 && !closer) break;
    await moveMap(rift, async () => {
      await stage.focus();
      for (let press = 0; press < Math.abs(across); press += 1) await page.keyboard.press(across > 0 ? 'ArrowLeft' : 'ArrowRight');
      for (let press = 0; press < Math.abs(down); press += 1) await page.keyboard.press(down > 0 ? 'ArrowUp' : 'ArrowDown');
      if (closer) await zoomIn.click();
    });
  }
  return rift;
}

test('keeps a reader who has logged in at the rift until they have found it again', { tag: '@graphics-card' }, async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 720 });
  // Turns the world map on, whatever its switch says in the environment under test.
  await page.route('**/api/v1/world-map/visibility', (route) => route.fulfill({ status: 204 }));
  await page.goto('/v57?place=shushan');
  const drawn = await page.evaluate(() => document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true }) !== null);
  expect(drawn, 'There is a graphics card to draw the login with').toBe(true);
  const map = page.getByRole('region', { name: wikiGalleryState('worldMap'), exact: true });
  await map.getByRole('button', { name: wikiGalleryState('openMapAt', { p0: '蜀山剑门' }) }).click();
  await map.getByRole('button', { name: worldMap('expand') }).click({ timeout: 20_000 });
  const fold = map.getByRole('button', { name: worldMap('fold'), exact: true });
  await expect(fold).toBeVisible();

  const rift = await findRift(page);
  const { x, y, width, height } = (await rift.boundingBox())!;
  await page.mouse.click(x + width / 2, y + height / 2);
  const sealed = map.getByRole('button', { name: worldMap('sealed', { p0: worldMap('fold') }), exact: true });
  await expect(sealed).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  // The names of the lands come back with the last of the login.
  await expect(map.getByRole('button', { name: worldMap('zoomIn') })).toBeVisible({ timeout: 20_000 });
  // It says that it is disabled, but a reader can press it all the same.
  await sealed.click({ force: true });
  await expect(map.getByRole('status')).toHaveText(worldMap('wayOut'));
  await page.keyboard.press('Escape');
  await expect(sealed).toBeVisible();
  await expect(page).toHaveURL(/[?&]place=shushan(?:&|$)/u);

  await findRift(page);
  await map.getByRole('button', { name: worldMap('rift') }).press('Enter');
  await expect(fold).toBeVisible({ timeout: 20_000 });
  await expect(map.getByRole('status')).toBeEmpty();
  await page.keyboard.press('Escape');
  await expect(map.getByRole('button', { name: worldMap('expand') })).toBeVisible();
  await expect(page).toHaveURL(/[?&]place=shushan(?:&|$)/u);
});
