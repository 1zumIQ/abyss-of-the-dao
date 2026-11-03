import { expect, test } from '@playwright/test';
import { startMobileControlsFixture } from './fixtures/mobile-controls-server';

let fixture: Awaited<ReturnType<typeof startMobileControlsFixture>>;
test.beforeAll(async () => { fixture = await startMobileControlsFixture(); });
test.afterAll(async () => { await fixture.close(); });

for (const app of ['workshop', 'wiki']) {
  test(`${app} mobile navigation and menu controls share the 40px size`, async ({ page }) => {
    await page.goto(app === 'wiki' ? fixture.wikiOrigin : fixture.origin);
    const search = page.getByRole('button', { name: 'Search', exact: true });
    const trigger = page.getByRole('button', { name: 'Open filters and settings', exact: true });
    for (const action of [search, trigger]) {
      await expect(action).toBeVisible();
      expect(await action.boundingBox()).toMatchObject({ width: 40, height: 40 });
    }
    expect(await page.getByRole('group', { name: 'Text view' }).boundingBox()).toMatchObject({ height: 40 });

    await trigger.click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await expect.poll(() => menu.evaluate((node) => node.getAnimations().length)).toBe(0);

    const sort = menu.getByRole('group', { name: app === 'wiki' ? 'Character sort order' : 'Directory sort' });
    expect(await sort.boundingBox()).toMatchObject({ height: 40 });
    if (app === 'workshop') {
      expect(await menu.getByRole('radiogroup', { name: 'Directory scope', exact: true }).boundingBox()).toMatchObject({ height: 40 });
    } else {
      const toggles = menu.getByRole('group', { name: 'Character quick options' }).getByRole('button');
      await expect(toggles).toHaveCount(3);
      for (const toggle of await toggles.all()) {
        expect(await toggle.boundingBox()).toMatchObject({ height: 40 });
      }
    }
    for (const name of ['Filters', 'Reset filters', 'Notifications', 'Settings']) {
      expect(await menu.getByRole('menuitem', { name, exact: true }).boundingBox()).toMatchObject({ height: 40 });
    }
    expect(await menu.getByRole('menuitemcheckbox', { name: 'Light mode' }).boundingBox()).toMatchObject({ height: 40 });

    await page.keyboard.press('Escape');
    await search.click();
    const input = page.getByRole('searchbox', { name: 'Search', exact: true });
    await input.fill('test');
    for (const action of [page.getByRole('button', { name: 'Clear search' }), page.getByRole('button', { name: 'Cancel', exact: true })]) {
      expect(await action.boundingBox()).toMatchObject({ height: 40 });
    }
  });
}
