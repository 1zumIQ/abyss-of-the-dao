import { expect, test, type Page } from '@playwright/test';

import { startSharedMobileShellFixture } from '../apps/workshop/tooling/browser-fixtures/mobile-shell/server';
import type { StaticReactSpa } from '../apps/workshop/tooling/browser-fixtures/navigation/static-react-spa';

let fixture: StaticReactSpa;
test.beforeAll(async () => {
  fixture = await startSharedMobileShellFixture();
});
test.afterAll(async () => { await fixture?.close(); });

async function openFixture(page: Page, query = '') {
  await page.goto(`${fixture.origin}/${query}`);
  await expect(page.getByRole('heading', { name: 'Shared mobile shell preview' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

function menuTrigger(page: Page) {
  return page.getByRole('button', { name: 'Open filters and settings', exact: true });
}

async function layoutSnapshot(page: Page) {
  return page.evaluate(() => ({
    documentHeight: document.documentElement.scrollHeight,
    scrollY: window.scrollY,
    mainTop: document.querySelector('main')!.getBoundingClientRect().top,
  }));
}

async function openAdministrationMenu(page: Page) {
  const tabs = page.getByRole('navigation', { name: 'Workshop tabs', includeHidden: true });
  const tabsBefore = await tabs.boundingBox();
  const layoutBefore = await layoutSnapshot(page);
  await menuTrigger(page).click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  // Wait for the opening animation so geometry reflects the settled menu.
  await expect.poll(() => menu.evaluate((node) => node.getAnimations().length)).toBe(0);
  expect(await tabs.boundingBox()).toEqual(tabsBefore);
  expect(await layoutSnapshot(page)).toEqual(layoutBefore);
  return { menu, tabs: tabsBefore! };
}

async function menuOverflow(page: Page) {
  return page.getByRole('menu')
    .evaluate((node) => node.scrollHeight - node.clientHeight);
}

test.describe('mobile menu height', () => {
  for (const viewport of [
    { width: 360, height: 623 },
    { width: 360, height: 640 },
    { width: 390, height: 844 },
  ]) {
    test(`uses the space above the tab bar at ${viewport.width}×${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openFixture(page);
      const { menu, tabs } = await openAdministrationMenu(page);

      expect(await menuOverflow(page)).toBeLessThanOrEqual(0);
      await expect(menu.getByRole('menuitem', { name: 'Settings' })).toBeInViewport({ ratio: 1 });
      const menuBox = (await menu.boundingBox())!;
      expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(tabs.y - 8);
    });
  }

  test('scrolls above the tab bar only when enlarged text exceeds the space', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await openFixture(page, '?root=20');
    const { menu, tabs } = await openAdministrationMenu(page);

    expect(await menuOverflow(page)).toBeGreaterThan(0);
    const menuBox = (await menu.boundingBox())!;
    expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(tabs.y - 8);

    await page.keyboard.press('End');
    const settings = menu.getByRole('menuitem', { name: 'Settings' });
    await expect(settings).toBeFocused();
    await expect(settings).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Enter');
    await expect(page.getByRole('list', { name: 'Events' }).getByRole('listitem')).toHaveText(['settings']);
  });
});
