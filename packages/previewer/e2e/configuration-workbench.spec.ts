import { expect, test } from '@playwright/test';
import { compileFixtureStyles, startStaticReactSpa, type StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';

let fixture: StaticReactSpa;
const shots = process.env.CONFIGURATION_WORKBENCH_SHOTS;
test.use({ isMobile: false, hasTouch: false });
test.beforeAll(async () => {
  fixture = await startStaticReactSpa({
    directory: new URL('./fixtures/configuration-workbench/', import.meta.url),
    conditions: ['cloudflare', 'style'],
    compiledStyles: await compileFixtureStyles(new URL('./styles.css', import.meta.url)),
  });
});
test.afterAll(async () => { await fixture?.close(); });

for (const viewport of [{ width: 1600, height: 1000 }, { width: 1280, height: 800 }, { width: 1024, height: 768 }]) {
  test(`the folded overview fits the workbench without page scroll at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(fixture.origin);
    const map = page.getByRole('group', { name: 'Configuration map' });
    await expect(map.getByRole('button', { name: '182 MODs need only 道源核心, group' })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    expect(overflow).toBeLessThanOrEqual(0);
    for (const theme of ['dark', 'light']) {
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      // Flat colour only: no gradient fills and no glow text shadows anywhere in the workbench.
      const decorated = await page.evaluate(() => [...document.querySelectorAll('main *')].flatMap((element) => {
        const style = getComputedStyle(element);
        const found = [];
        if (style.backgroundImage.includes('gradient')) found.push(`${element.className}: ${style.backgroundImage}`);
        if (style.textShadow !== 'none') found.push(`${element.className}: text-shadow ${style.textShadow}`);
        return found;
      }));
      expect(decorated).toEqual([]);
      await page.waitForTimeout(250);
      if (shots) await page.screenshot({ path: `${shots}/overview-${viewport.width}-${theme}.png` });
    }
  });
}

test('a group list, focus and search render over the map at 1600px', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto(fixture.origin);
  const map = page.getByRole('group', { name: 'Configuration map' });
  await map.getByRole('button', { name: '182 MODs need only 道源核心, group' }).click();
  const list = page.getByRole('dialog', { name: '182 MODs' });
  await expect(list).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/group-list-1600.png` });
  await list.getByRole('button', { name: 'Close 182 MODs' }).click();

  await map.getByRole('button', { name: /^青云宗扩展, MOD, / }).click();
  await expect(page.getByRole('tab', { name: 'Details' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: /^Checks/ })).toHaveAttribute('aria-selected', 'false');
  await page.mouse.move(800, 900);
  // Focus draws the whole neighbourhood at full strength; only the overview dims what needs nothing.
  const neighbour = map.getByRole('button', { name: /^宗门系统, / });
  await expect.poll(() => neighbour.evaluate((element) => getComputedStyle(element).opacity)).toBe('1');
  if (shots) await page.screenshot({ path: `${shots}/focus-1600.png` });

  await page.keyboard.press('/');
  await expect(page.getByRole('combobox', { name: /Search/ })).toBeFocused();
  await page.keyboard.type('青云');
  await page.waitForTimeout(250);
  if (shots) await page.screenshot({ path: `${shots}/search-1600.png` });
});
