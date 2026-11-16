import { fileURLToPath } from 'node:url';

import { devices, expect, test, type Locator, type Page } from '@playwright/test';

import { startSharedMobileShellFixture } from './fixtures/mobile-shell/server';
import type { StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';

test.use({ ...devices['Pixel 5'], viewport: { width: 390, height: 844 } });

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
  test('topbar actions and menu rows use the shared control height', async ({ page }) => {
    await openFixture(page);
    const topbarAction = await page.getByRole('button', { name: 'Open filters and settings', exact: true }).boundingBox();
    expect(topbarAction).not.toBeNull();
    expect(topbarAction!.height).toBeCloseTo(40, 1);

    const { menu } = await openAdministrationMenu(page);
    const menuItem = await menu.getByRole('menuitem', { name: 'Review queue', exact: true }).boundingBox();
    expect(menuItem).not.toBeNull();
    expect(menuItem!.height).toBeCloseTo(40, 1);
  });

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
    await page.setViewportSize({ width: 360, height: 480 });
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

test.describe('mobile menu filter controls', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  function events(page: Page) {
    return page.getByRole('list', { name: 'Events' }).getByRole('listitem');
  }

  async function openFromKeyboard(page: Page) {
    await menuTrigger(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu')).toBeVisible();
  }

  test('joins arrow, Home/End and typeahead navigation with standard rows', async ({ page }) => {
    await openFixture(page, '?scenario=filters');
    await openFromKeyboard(page);
    const menu = page.getByRole('menu');
    const filters = menu.getByRole('menuitem', { name: 'Filters', exact: true });
    const reset = menu.getByRole('menuitem', { name: 'Reset filters' });
    const sort = menu.getByRole('menuitem', { name: 'Sort' });
    const settings = menu.getByRole('menuitem', { name: 'Settings' });

    await expect(menu.getByRole('group', { name: 'Filter actions' })).toContainText('Filters');
    await expect(filters).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(reset).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(sort).toBeFocused();
    await page.keyboard.press('End');
    await expect(settings).toBeFocused();
    await page.keyboard.press('Home');
    await expect(filters).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(settings).toBeFocused();
    await page.keyboard.press('r');
    await expect(reset).toBeFocused();

    // Standard toggle and submenu rows keep working beside the custom row.
    await page.keyboard.press('End');
    await expect(settings).toBeFocused();
    await page.keyboard.press('ArrowUp');
    const lightMode = menu.getByRole('menuitemcheckbox', { name: 'Light mode' });
    await expect(lightMode).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(lightMode).toBeChecked();
    await page.keyboard.press('Home');
    await expect(filters).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(reset).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(sort).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('menuitem', { name: 'Newest' })).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(sort).toBeFocused();
    expect(await events(page).count()).toBe(0);
  });

  test('keyboard activation runs the same actions as touch and returns focus', async ({ page }) => {
    await openFixture(page, '?scenario=filters');
    await openFromKeyboard(page);
    await expect(page.getByRole('menuitem', { name: 'Filters', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(events(page)).toHaveText(['open filters']);
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(menuTrigger(page)).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Filters', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: 'Reset filters' })).toBeFocused();
    await page.keyboard.press(' ');
    await expect(events(page)).toHaveText(['open filters', 'reset filters']);
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(menuTrigger(page)).toBeFocused();

    await menuTrigger(page).tap();
    await page.getByRole('menuitem', { name: 'Filters', exact: true }).tap();
    await menuTrigger(page).tap();
    await page.getByRole('menuitem', { name: 'Reset filters' }).tap();
    await expect(events(page)).toHaveText(['open filters', 'reset filters', 'open filters', 'reset filters']);
  });

  test('keeps a disabled reset control unavailable', async ({ page }) => {
    await openFixture(page, '?scenario=filters&reset-disabled');
    await openFromKeyboard(page);
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem', { name: 'Reset filters' })).toBeDisabled();
    await expect(menu.getByRole('menuitem', { name: 'Filters', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem', { name: 'Sort' })).toBeFocused();
    await page.keyboard.press('r');
    await expect(menu.getByRole('menuitem', { name: 'Reset filters' })).not.toBeFocused();
    await menu.getByRole('menuitem', { name: 'Reset filters' }).click({ force: true });
    await expect(menu).toBeVisible();
    expect(await events(page).count()).toBe(0);
  });
});

test.describe('mobile search composition', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('keeps search open when Escape ends an active IME composition', async ({ page }) => {
    await openFixture(page);
    const trigger = page.getByRole('button', { name: 'Search packages', exact: true });
    await trigger.click();
    const input = page.getByRole('searchbox', { name: 'Search packages' });
    await expect(input).toBeFocused();
    await input.fill('before');
    await expect(input).toHaveValue('before');

    const client = await page.context().newCDPSession(page);
    await client.send('Input.imeSetComposition', { text: '东', selectionStart: 1, selectionEnd: 1 });
    await expect(input).toHaveValue('before东');
    await page.keyboard.press('Escape');
    await expect(input).toBeVisible();
    await expect(input).toBeFocused();

    await expect(input).toHaveValue(/^before/);
    const events = page.getByRole('list', { name: 'Events', includeHidden: true }).getByRole('listitem', { includeHidden: true });
    await expect(events.last()).toHaveText('query before');

    // Completing the composition commits the composed text as before.
    await client.send('Input.insertText', { text: '东' });
    await expect(input).toHaveValue('before东');
    await expect(events.last()).toHaveText('query before东');

    await page.keyboard.press('Escape');
    await expect(input).toBeHidden();
    await expect(trigger).toBeFocused();
  });
});

test.describe('mobile top bar slots', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  async function box(locator: Locator) {
    const value = await locator.boundingBox();
    expect(value).not.toBeNull();
    return value!;
  }

  for (const variant of ['slots', 'slots-back'] as const) {
    test(`keeps a long title on the bar's centre with every slot filled (${variant})`, async ({ page }) => {
      await openFixture(page, `?scenario=${variant}`);
      const bar = await box(page.getByRole('banner'));
      const title = await box(page.getByRole('heading', { level: 1 }));
      expect(title.x + title.width / 2).toBeCloseTo(bar.x + bar.width / 2, 0);
      await expect(page.getByRole('banner').getByRole('status')).toContainText(/Not saved.*Connected/);
    });
  }

  test('sizes Back to top and the dock like the top bar controls and aligns Back to top under the last one', async ({ page }) => {
    await openFixture(page, '?scenario=slots');
    await page.evaluate(() => window.scrollTo(0, 400));
    const top = page.getByRole('button', { name: 'Back to top', exact: true });
    await expect(top).toBeVisible();
    await expect.poll(() => top.evaluate((node) => node.getAnimations().length)).toBe(0);

    const dock = await box(page.getByRole('toolbar', { name: 'Page actions' }));
    const topBox = await box(top);
    const tabs = await box(page.getByRole('navigation', { name: 'Workshop tabs', includeHidden: true }));
    const lastControl = await box(page.getByRole('banner').getByRole('button').last());
    expect(topBox.height).toBeCloseTo(lastControl.height, 1);
    expect(topBox.width).toBeCloseTo(lastControl.width, 1);
    expect(dock.height).toBeCloseTo(lastControl.height, 1);
    expect(topBox.x + topBox.width / 2).toBeCloseTo(lastControl.x + lastControl.width / 2, 1);
    expect(topBox.y + topBox.height / 2).toBeCloseTo(dock.y + dock.height / 2, 1);
    expect(dock.y + dock.height).toBeLessThan(tabs.y);
    expect(dock.x + dock.width).toBeLessThanOrEqual(topBox.x);
  });

  test('moves Close Workshop to the top of the menu while a back link holds the lead', async ({ page }) => {
    await openFixture(page, '?scenario=slots-back');
    const banner = page.getByRole('banner');
    await expect(banner.getByRole('link', { name: 'Back to directory' })).toBeVisible();
    await expect(banner.getByRole('button', { name: 'Close Workshop' })).toHaveCount(0);
    await menuTrigger(page).click();
    await expect(page.getByRole('menu').getByRole('menuitem').first()).toHaveAccessibleName('Close Workshop');
  });
});

test.describe('slot bar boards', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  const shots = process.env.MOBILE_SHELL_SHOTS;

  // TopbarPhoneConfig, TopbarPhoneDraft and TopbarPhoneMenu (MobileBar.dc.html), scrolled so Back to top shows.
  for (const [board, name] of [['config', 'TopbarPhoneConfig'], ['draft', 'TopbarPhoneDraft'], ['menu', 'TopbarPhoneMenu']] as const) {
    test(`draws the ${name} board`, async ({ page }) => {
      await page.route('**/daoyuan-logo.png', (route) => route.fulfill({
        path: fileURLToPath(new URL('../../../apps/workshop/public/daoyuan-logo.png', import.meta.url)),
        contentType: 'image/png',
      }));
      await page.goto(`${fixture.origin}/?board=${board}`);
      await page.evaluate(() => document.fonts.ready);
      // The Config and Draft boards show Back to top in the float slot; the Menu board shows none.
      if (board !== 'menu') {
        await page.evaluate(() => window.scrollTo(0, 400));
        await expect(page.getByRole('button', { name: 'Back to top', exact: true })).toBeVisible();
      }
      const tabs = await page.getByRole('navigation', { name: 'Workshop tabs' }).boundingBox();
      const dock = await page.getByRole('toolbar', { name: 'Page actions' }).boundingBox();
      // The 62px tab bar floats 12px above the foot; the 40px dock sits 12px above it.
      expect(tabs!.x).toBeCloseTo(12, 0);
      expect(tabs!.y).toBeCloseTo(844 - 12 - 62, 0);
      expect(tabs!.width).toBeCloseTo(390 - 24, 0);
      expect(tabs!.height).toBeCloseTo(62, 0);
      expect(dock && dock.y + dock.height).toBeCloseTo(844 - 86, 0);
      expect(dock?.height).toBeCloseTo(40, 0);
      const current = page.getByRole('navigation', { name: 'Workshop tabs' }).locator('[aria-current="page"]');
      expect(await current.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
      if (board === 'menu') {
        await page.getByRole('button', { name: 'Open filters and settings' }).click();
        const menu = page.getByRole('menu');
        await expect(menu.getByRole('menuitem').first()).toHaveAccessibleName('Close Workshop');
        // Light mode says Off at the row's end instead of drawing a switch.
        await expect(menu.getByRole('menuitemcheckbox', { name: 'Light mode' })).toContainText('Off');
        await expect.poll(() => menu.evaluate((node) => node.getAnimations().length)).toBe(0);
        const box = (await menu.boundingBox())!;
        expect(box.x).toBeCloseTo(390 - 10 - 262, 0);
        expect(box.y).toBeCloseTo(70, 0);
        expect(box.width).toBeCloseTo(262, 0);
        expect(await menu.getByRole('menuitem', { name: 'Settings' }).evaluate((node) => node.getBoundingClientRect().height)).toBe(44);
      }
      if (shots) {
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${shots}/${name}.png` });
      }
    });
  }

  test('keeps a separate WIKI destination round and gold beside the slot bar', async ({ page }) => {
    await page.goto(`${fixture.origin}/?board=config&wiki`);
    const wiki = page.getByRole('link', { name: 'WIKI' });
    const box = (await wiki.boundingBox())!;
    expect(box.width).toBeCloseTo(58, 0);
    expect(box.height).toBeCloseTo(58, 0);
    expect(await wiki.evaluate((node) => getComputedStyle(node).borderRadius)).toBe('50%');
    const tabs = (await page.getByRole('navigation', { name: 'Workshop tabs' }).boundingBox())!;
    expect(box.y + box.height / 2).toBeCloseTo(tabs.y + tabs.height / 2, 0);
    if (shots) await page.screenshot({ path: `${shots}/slot-bar-wiki.png` });
  });
});
