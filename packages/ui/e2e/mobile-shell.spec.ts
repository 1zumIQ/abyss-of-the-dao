import { fileURLToPath } from 'node:url';

import { devices, expect, test, type Page } from '@playwright/test';

import { startSharedMobileShellFixture } from './fixtures/mobile-shell/server';
import type { StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';
import {
  bounds as box,
  expectAbove,
  expectAligned,
  expectContained,
  settleAnimations,
  type Box,
} from '@daoyuan/config/testing/browser-geometry';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';

test.use({ ...devices['Pixel 5'], viewport: { width: 390, height: 844 } });

let fixture: StaticReactSpa;
test.beforeAll(async () => {
  fixture = await startSharedMobileShellFixture();
});
test.afterAll(async () => { await fixture?.close(); });

const t = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) =>
  translate(uiMessages, 'en', key, parameters);
// The fixture's own copy: its tab bar, menu rows and event log.
const tabsName = 'Workshop tabs';
const settingsName = 'Settings';
const closeWorkshopName = 'Close Workshop';
const eventsName = 'Events';

/** The layout viewport, without a scrollbar. */
async function viewport(page: Page): Promise<Box> {
  return page.evaluate(() => ({
    x: 0, y: 0, width: document.documentElement.clientWidth, height: document.documentElement.clientHeight,
  }));
}

async function openFixture(page: Page, query = '') {
  await page.goto(`${fixture.origin}/${query}`);
  await expect(page.getByRole('heading', { name: 'Shared mobile shell preview' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

function menuTrigger(page: Page) {
  return page.getByRole('button', { name: t('openSettings'), exact: true });
}

async function layoutSnapshot(page: Page) {
  return page.evaluate(() => ({
    documentHeight: document.documentElement.scrollHeight,
    scrollY: window.scrollY,
    mainTop: document.querySelector('main')!.getBoundingClientRect().top,
  }));
}

async function openAdministrationMenu(page: Page) {
  const tabs = page.getByRole('navigation', { name: tabsName, includeHidden: true });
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
    const topbarAction = await box(menuTrigger(page));

    const { menu } = await openAdministrationMenu(page);
    const menuItem = await box(menu.getByRole('menuitem', { name: 'Review queue', exact: true }));
    expect(Math.abs(menuItem.height - topbarAction.height)).toBeLessThanOrEqual(1);
  });

  // The shortest phone that still holds the whole menu, and a common tall phone.
  for (const size of [{ width: 360, height: 623 }, { width: 390, height: 844 }]) {
    test(`uses the space above the tab bar at ${size.width}×${size.height}`, async ({ page }) => {
      await page.setViewportSize(size);
      await openFixture(page);
      const { menu, tabs } = await openAdministrationMenu(page);

      expect(await menuOverflow(page)).toBeLessThanOrEqual(0);
      await expect(menu.getByRole('menuitem', { name: settingsName })).toBeInViewport({ ratio: 1 });
      expectAbove(await box(menu), tabs);
    });
  }

  test('scrolls above the tab bar only when enlarged text exceeds the space', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 480 });
    await openFixture(page, '?root=20');
    const { menu, tabs } = await openAdministrationMenu(page);

    expect(await menuOverflow(page)).toBeGreaterThan(0);
    expectAbove(await box(menu), tabs);

    await page.keyboard.press('End');
    const settings = menu.getByRole('menuitem', { name: settingsName });
    await expect(settings).toBeFocused();
    await expect(settings).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Enter');
    await expect(page.getByRole('list', { name: eventsName }).getByRole('listitem')).toHaveText(['settings']);
  });
});

test.describe('mobile menu filter controls', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  function events(page: Page) {
    return page.getByRole('list', { name: eventsName }).getByRole('listitem');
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
    const filters = menu.getByRole('menuitem', { name: t('filters'), exact: true });
    const reset = menu.getByRole('menuitem', { name: t('resetFilters') });
    const sort = menu.getByRole('menuitem', { name: 'Sort' });
    const settings = menu.getByRole('menuitem', { name: settingsName });

    await expect(menu.getByRole('group', { name: t('filterActions') })).toContainText(t('filters'));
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
    await expect(page.getByRole('menuitem', { name: t('filters'), exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(events(page)).toHaveText(['open filters']);
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(menuTrigger(page)).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: t('filters'), exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: t('resetFilters') })).toBeFocused();
    await page.keyboard.press(' ');
    await expect(events(page)).toHaveText(['open filters', 'reset filters']);
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(menuTrigger(page)).toBeFocused();

    await menuTrigger(page).tap();
    await page.getByRole('menuitem', { name: t('filters'), exact: true }).tap();
    await menuTrigger(page).tap();
    await page.getByRole('menuitem', { name: t('resetFilters') }).tap();
    await expect(events(page)).toHaveText(['open filters', 'reset filters', 'open filters', 'reset filters']);
  });

  test('keeps a disabled reset control unavailable', async ({ page }) => {
    await openFixture(page, '?scenario=filters&reset-disabled');
    await openFromKeyboard(page);
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem', { name: t('resetFilters') })).toBeDisabled();
    await expect(menu.getByRole('menuitem', { name: t('filters'), exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem', { name: 'Sort' })).toBeFocused();
    await page.keyboard.press('r');
    await expect(menu.getByRole('menuitem', { name: t('resetFilters') })).not.toBeFocused();
    await menu.getByRole('menuitem', { name: t('resetFilters') }).click({ force: true });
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
    const events = page.getByRole('list', { name: eventsName, includeHidden: true }).getByRole('listitem', { includeHidden: true });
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

  for (const variant of ['slots', 'slots-back'] as const) {
    test(`keeps a long title on the bar's centre with every slot filled (${variant})`, async ({ page }) => {
      await openFixture(page, `?scenario=${variant}`);
      const bar = await box(page.getByRole('banner'));
      const title = await box(page.getByRole('heading', { level: 1 }));
      expectAligned(title, bar, 'centerX');
      await expect(page.getByRole('banner').getByRole('status')).toContainText(/Not saved.*Connected/);
    });
  }

  test('sizes Back to top and the dock like the top bar controls and aligns Back to top under the last one', async ({ page }) => {
    await openFixture(page, '?scenario=slots');
    await page.evaluate(() => window.scrollTo(0, 400));
    const top = page.getByRole('button', { name: t('backToTop'), exact: true });
    await expect(top).toBeVisible();
    await expect.poll(() => top.evaluate((node) => node.getAnimations().length)).toBe(0);

    const dock = await box(page.getByRole('toolbar', { name: t('pageActions') }));
    const topBox = await box(top);
    const tabs = await box(page.getByRole('navigation', { name: tabsName, includeHidden: true }));
    const lastControl = await box(page.getByRole('banner').getByRole('button').last());
    expect(topBox.height).toBeCloseTo(lastControl.height, 1);
    expect(topBox.width).toBeCloseTo(lastControl.width, 1);
    expect(dock.height).toBeCloseTo(lastControl.height, 1);
    expectAligned(topBox, lastControl, 'centerX');
    expectAligned(topBox, dock, 'centerY');
    expectAbove(dock, tabs);
    expect(dock.x + dock.width).toBeLessThanOrEqual(topBox.x);
  });

  test('moves Close Workshop to the top of the menu while a back link holds the lead', async ({ page }) => {
    await openFixture(page, '?scenario=slots-back');
    const banner = page.getByRole('banner');
    await expect(banner.getByRole('link', { name: 'Back to directory' })).toBeVisible();
    await expect(banner.getByRole('button', { name: closeWorkshopName })).toHaveCount(0);
    await menuTrigger(page).click();
    await expect(page.getByRole('menu').getByRole('menuitem').first()).toHaveAccessibleName(closeWorkshopName);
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
        await expect(page.getByRole('button', { name: t('backToTop'), exact: true })).toBeVisible();
      }
      const frame = await viewport(page);
      const tabs = await box(page.getByRole('navigation', { name: tabsName }));
      const dock = await box(page.getByRole('toolbar', { name: t('pageActions') }));
      // The tab bar floats inside the screen with one inset on its sides and below it; the dock sits that
      // inset above it, as tall as the top bar's controls.
      const inset = tabs.x;
      expect(inset).toBeGreaterThan(0);
      expect(Math.abs(frame.width - tabs.x - tabs.width - inset), 'right inset').toBeLessThanOrEqual(1);
      expect(Math.abs(frame.height - tabs.y - tabs.height - inset), 'bottom inset').toBeLessThanOrEqual(1);
      expect(Math.abs(tabs.y - dock.y - dock.height - inset), 'dock gap').toBeLessThanOrEqual(1);
      // The ⋯ trigger names its badge after the settings label, so it is matched by that label's words.
      const boardMenuTrigger = page.getByRole('button', { name: t('openSettings') });
      const triggerBox = await box(boardMenuTrigger);
      expect(Math.abs(dock.height - triggerBox.height)).toBeLessThanOrEqual(1);
      const current = page.getByRole('navigation', { name: tabsName }).locator('[aria-current="page"]');
      expect(await current.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
      if (board === 'menu') {
        await boardMenuTrigger.click();
        const menu = page.getByRole('menu');
        await expect(menu.getByRole('menuitem').first()).toHaveAccessibleName(closeWorkshopName);
        // Light mode says Off at the row's end instead of drawing a switch.
        await expect(menu.getByRole('menuitemcheckbox', { name: t('lightMode') })).toContainText(t('toggleOff'));
        await expect.poll(() => menu.evaluate((node) => node.getAnimations().length)).toBe(0);
        // The menu drops below the top bar, inside the screen, reaching past the trigger's start.
        const menuBox = await box(menu);
        await expectContained(menuBox, frame);
        expectAbove(await box(page.getByRole('banner')), menuBox);
        expect(menuBox.x + menuBox.width).toBeGreaterThan(triggerBox.x);
        // Every row, toggles included, shares one height.
        const rowHeights = await menu.getByRole('menuitem').or(menu.getByRole('menuitemcheckbox'))
          .evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height));
        for (const height of rowHeights) expect(Math.abs(height - rowHeights[0]!)).toBeLessThanOrEqual(0.5);
      }
      if (shots) {
        await settleAnimations(page);
        await page.screenshot({ path: `${shots}/${name}.png` });
      }
    });
  }

  test('keeps a separate WIKI destination round and gold beside the slot bar', async ({ page }) => {
    await page.goto(`${fixture.origin}/?board=config&wiki`);
    const wiki = page.getByRole('link', { name: 'WIKI' });
    const wikiBox = await box(wiki);
    expect(Math.abs(wikiBox.width - wikiBox.height), 'as wide as tall').toBeLessThanOrEqual(1);
    expect(await wiki.evaluate((node) => getComputedStyle(node).borderRadius)).toBe('50%');
    const tabs = await box(page.getByRole('navigation', { name: tabsName }));
    expectAligned(wikiBox, tabs, 'centerY');
    // Beside the bar, not inside it.
    expect(wikiBox.x >= tabs.x + tabs.width - 1 || wikiBox.x + wikiBox.width <= tabs.x + 1).toBe(true);
    if (shots) await page.screenshot({ path: `${shots}/slot-bar-wiki.png` });
  });
});
