import { fileURLToPath } from 'node:url';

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
      // Flat colour only: no gradient fills and no glow text shadows anywhere in the workbench; the canvas's
      // 22px dot grid is the one radial pattern the board draws.
      const decorated = await page.evaluate(() => [...document.querySelectorAll('main *')].flatMap((element) => {
        const style = getComputedStyle(element);
        const found = [];
        const dotGrid = style.backgroundImage.startsWith('radial-gradient') && style.backgroundSize === '22px 22px';
        if (style.backgroundImage.includes('gradient') && !dotGrid) found.push(`${element.className}: ${style.backgroundImage}`);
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

test('the inspector draws the design’s tabs, checks, details and adjustments in both themes', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto(fixture.origin);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const tabs = inspector.getByRole('tablist', { name: 'Inspector' });
  await expect(tabs.getByRole('tab', { name: /^Checks/ })).toHaveAttribute('aria-selected', 'true');
  // The bar is 44px with text tabs; the selected one carries a 2px gold underline.
  expect(await tabs.evaluate((element) => element.getBoundingClientRect().height)).toBe(44);
  await expect(inspector.getByText(/^Resolve first · \d+$/)).toBeVisible();
  // Arrow keys move along the tabs and select as they go.
  await tabs.getByRole('tab', { name: /^Checks/ }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.getByRole('tab', { name: /^Adjustments/ })).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.getByRole('tab', { name: /^Adjustments/ })).toBeFocused();
  await expect(inspector.getByText('Will change version')).toBeVisible();
  await expect(inspector.getByRole('button', { name: 'Undo · 3 steps' })).toBeEnabled();
  for (const theme of ['dark', 'light']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    await page.waitForTimeout(200);
    if (shots) await page.screenshot({ path: `${shots}/adjustments-1600-${theme}.png` });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  const map = page.getByRole('group', { name: 'Configuration map' });
  await map.getByRole('button', { name: /^青云宗扩展, MOD, / }).click();
  await expect(inspector.getByRole('switch', { name: /toggle/i }).first()).toBeVisible();
  await expect(inspector.getByRole('list', { name: /^Entries · / })).toBeVisible();
  await page.mouse.move(800, 900);
  for (const theme of ['dark', 'light']) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    await page.waitForTimeout(250);
    if (shots) await page.screenshot({ path: `${shots}/details-1600-${theme}.png` });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.getByRole('button', { name: 'Back to overview' }).click();
  await map.getByRole('button', { name: '182 MODs need only 道源核心, group' }).click();
  await page.getByRole('dialog', { name: '182 MODs' }).getByRole('button', { name: 'Close 182 MODs' }).click();
  await expect(inspector.getByRole('button', { name: 'Open list' })).toBeVisible();
  await page.waitForTimeout(250);
  if (shots) await page.screenshot({ path: `${shots}/group-1600.png` });
});

/** No document scroll, and no gradient fills or glow shadows anywhere on the page or its sheets. */
async function expectFlatAndStill(page: import('@playwright/test').Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  expect(overflow).toBeLessThanOrEqual(0);
  const decorated = await page.evaluate(() => [...document.querySelectorAll('body *')].flatMap((element) => {
    const style = getComputedStyle(element);
    const found = [];
    // The map's dot grid: 22px on the desktop, 20px on a phone, as the boards draw it.
    const dotGrid = style.backgroundImage.startsWith('radial-gradient') && ['22px 22px', '20px 20px'].includes(style.backgroundSize);
    if (style.backgroundImage.includes('gradient') && !dotGrid) {
      found.push(`${element.className}: ${style.backgroundImage}`);
    }
    if (style.textShadow !== 'none') found.push(`${element.className}: text-shadow ${style.textShadow}`);
    return found;
  }));
  expect(decorated).toEqual([]);
}

/** Whether something other than the element itself, or what it contains, is drawn over its centre. */
async function covered(locator: import('@playwright/test').Locator): Promise<string | null> {
  return locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return top && (top === element || element.contains(top)) ? null : (top?.className.toString() ?? 'nothing');
  });
}

const desktopTavern = ['read', 'reading', 'loaded', 'verifying', 'confirm', 'saving', 'failed'] as const;

test('the Tavern task steps through the command bar, each busy step in its place', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const widths = new Map<string, number>();
  for (const step of desktopTavern) {
    await page.goto(`${fixture.origin}/?page=1&mode=tavern&step=${step}`);
    const task = page.locator('[class*="commandBar__task"]');
    await expect(task).toBeVisible();
    const buttons = task.getByRole('button');
    widths.set(step, await buttons.first().evaluate((element) => element.getBoundingClientRect().width));
    if (step === 'confirm') {
      await expect(task.getByRole('button', { name: 'Cancel' })).toBeVisible();
      await expect(task.getByRole('button', { name: 'Confirm save' })).toBeEnabled();
      await expect(page.getByText('4 adjustments, 14 entries; confirm to apply')).toBeVisible();
    }
    if (step === 'saving') {
      await expect(page.getByText('Saving; keep SillyTavern open')).toBeVisible();
      await expect(task.getByRole('button', { name: 'Saving' })).toBeDisabled();
    }
    if (step === 'failed') {
      // A failed save turns the toast into a warning with an outline "Copy failure details" button, as the board words it.
      await expect(page.locator('.c-toaster__toast button').filter({ hasText: 'Copy failure details' })).toBeVisible();
    }
    if (step === 'loaded' || step === 'confirm') {
      // Checks carry the runtime notice only Tavern can give.
      await page.getByRole('tab', { name: /^Checks/ }).click();
      await expect(page.getByText('Character scripts are off in Tavern Helper')).toBeVisible();
    }
    await expectFlatAndStill(page);
    await page.waitForTimeout(300);
    if (shots) await page.screenshot({ path: `${shots}/tavern-${step}-1600.png` });
  }
  // Read character → Reading and Read again → its busy states keep the first step's width.
  expect(widths.get('reading')).toBe(widths.get('read'));
  expect(widths.get('verifying')).toBe(widths.get('loaded'));

  for (const session of ['connecting', 'expired'] as const) {
    await page.goto(`${fixture.origin}/?page=1&mode=tavern&step=loaded&session=${session}`);
    const task = page.locator('[class*="commandBar__task"]');
    await expect(task.getByRole('button', { name: session === 'connecting' ? 'Connecting' : 'Session expired' })).toBeDisabled();
    await page.waitForTimeout(200);
    if (shots) await page.screenshot({ path: `${shots}/tavern-${session}-1600.png` });
  }
});

test('between 40rem and 64rem the desktop workbench keeps one line with the rail folded', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto(`${fixture.origin}/?page=1&mode=file`);
  await expect(page.getByRole('complementary', { name: 'Browse' })).toHaveAttribute('data-expanded', 'false');
  const bar = page.locator('[class*="commandBar_"]').first();
  expect(await bar.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  await expectFlatAndStill(page);
  if (shots) await page.screenshot({ path: `${shots}/tablet-768.png` });
});

/** Focus 青云宗扩展 from the map, with its details loaded. */
async function focusQingyun(page: import('@playwright/test').Page) {
  await page.getByRole('group', { name: 'Configuration map' }).getByRole('button', { name: /^青云宗扩展, MOD, / }).click();
  await expect(page.getByRole('switch').first()).toBeVisible();
  await page.mouse.move(2, 2);
}

/**
 * Every desktop board of the design, at its size and in its state, saved as board-<Board>.png beside the
 * design's renders for a side-by-side check.
 */
const boards: readonly Readonly<{
  name: string;
  query: string;
  viewport?: { width: number; height: number };
  theme?: 'light';
  arrange?(page: import('@playwright/test').Page): Promise<void>;
}>[] = [
  { name: 'ConfigDesk', query: 'mode=file' },
  { name: 'ConfigDeskFocus', query: 'mode=file', arrange: focusQingyun },
  {
    name: 'ConfigDeskSearch',
    query: 'mode=file',
    arrange: async (page) => {
      await page.keyboard.press('/');
      await page.keyboard.type('青云');
      await expect(page.getByRole('listbox', { name: 'Search results' })).toBeVisible();
    },
  },
  {
    name: 'ConfigDeskCategory',
    query: 'mode=file',
    arrange: async (page) => {
      await page.getByRole('complementary', { name: 'Browse' }).getByRole('button', { name: /^MOD/ }).first().click();
      await expect(page.getByRole('dialog', { name: /^MOD/ })).toBeVisible();
    },
  },
  { name: 'ConfigDeskLaptop', query: 'mode=file', viewport: { width: 1280, height: 800 }, arrange: focusQingyun },
  { name: 'ConfigDeskTablet', query: 'mode=file', viewport: { width: 1024, height: 768 } },
  { name: 'ConfigDeskEmpty', query: 'mode=empty' },
  { name: 'ConfigDeskLight', query: 'mode=file', theme: 'light', arrange: focusQingyun },
  {
    name: 'ConfigDeskTavern',
    query: 'mode=tavern&step=confirm',
    arrange: async (page) => {
      await page.getByRole('tab', { name: /^Adjustments/ }).click();
      await page.getByRole('button', { name: 'Legend' }).click();
      await expect(page.getByRole('dialog', { name: 'Legend' })).toBeVisible();
    },
  },
  { name: 'ConfigDeskTavernConnecting', query: 'mode=tavern&step=read&session=connecting' },
  { name: 'ConfigDeskTavernRead', query: 'mode=tavern&step=read' },
  { name: 'ConfigDeskTavernLoaded', query: 'mode=tavern&step=loaded' },
  {
    name: 'ConfigDeskTavernSaving',
    query: 'mode=tavern&step=saving',
    arrange: async (page) => { await page.getByRole('tab', { name: /^Adjustments/ }).click(); },
  },
  { name: 'ConfigDeskTavernFailed', query: 'mode=tavern&step=failed' },
];

for (const board of boards) {
  test(`board ${board.name} draws flat at ${board.viewport?.width ?? 1600}px`, async ({ page }) => {
    await page.setViewportSize(board.viewport ?? { width: 1600, height: 1000 });
    await page.goto(`${fixture.origin}/?page=1&${board.query}`);
    if (board.theme) await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, board.theme);
    await expect(page.locator('[class*="commandBar_"]').first()).toBeVisible();
    await board.arrange?.(page);
    await page.waitForTimeout(300);
    await expectFlatAndStill(page);
    // Nor any sideways scroll.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (shots) await page.screenshot({ path: `${shots}/board-${board.name}.png` });
  });
}

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  // The shell's brand mark, as Workshop serves it.
  test.beforeEach(async ({ page }) => {
    await page.route('**/daoyuan-logo.png', (route) => route.fulfill({
      path: fileURLToPath(new URL('../../../apps/workshop/public/daoyuan-logo.png', import.meta.url)),
      contentType: 'image/png',
    }));
  });

  // One shot per design board (ConfigPhone*.dc.html), at the board's 390×844, named as the board.
  const boards: ReadonlyArray<readonly [string, string, ((page: import('@playwright/test').Page) => Promise<void>)?]> = [
    ['ConfigPhone', 'mode=file'],
    ['ConfigPhoneLight', 'mode=file', async (page) => {
      await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    }],
    ['ConfigPhoneNode', 'mode=file', async (page) => {
      await page.locator('[aria-label^="青云宗扩展, MOD, "]').click();
      await expect(page.getByRole('dialog', { name: '青云宗扩展' }).getByRole('switch').first()).toBeVisible();
    }],
    ['ConfigPhoneEntries', 'mode=file', async (page) => {
      await page.locator('[aria-label^="青云宗扩展, MOD, "]').click();
      const sheet = page.getByRole('dialog', { name: '青云宗扩展' });
      await sheet.getByRole('button', { name: 'Raise the sheet to show entries' }).click();
      await sheet.getByRole('tab', { name: /^Entries/ }).click();
    }],
    ['ConfigPhoneChecks', 'mode=file', async (page) => {
      await page.getByRole('button', { name: /^Open checks: / }).click();
    }],
    ['ConfigPhoneMenu', 'mode=file', async (page) => {
      await page.getByRole('button', { name: /^More/ }).click();
    }],
    ['ConfigPhoneSearch', 'mode=file', async (page) => {
      await page.getByRole('button', { name: /^Search 312 items/ }).click();
      await expect(page.getByRole('searchbox', { name: 'Search items, groups and entries' })).toBeFocused();
      await page.keyboard.type('青云');
    }],
    ['ConfigPhoneBrowse', 'mode=file', async (page) => {
      await page.getByRole('button', { name: 'Browse' }).click();
    }],
    ['ConfigPhoneCategory', 'mode=file', async (page) => {
      await page.getByRole('button', { name: 'Browse' }).click();
      await page.getByRole('dialog', { name: 'Browse' }).getByRole('button', { name: /^MOD, / }).click();
    }],
    ['ConfigPhoneEmpty', 'mode=empty'],
    ['ConfigPhoneTavern', 'mode=tavern&step=confirm'],
    ['ConfigPhoneTavernConnecting', 'mode=tavern&step=read&session=connecting'],
    ['ConfigPhoneTavernRead', 'mode=tavern&step=read'],
    ['ConfigPhoneTavernLoaded', 'mode=tavern&step=loaded'],
    ['ConfigPhoneTavernMenu', 'mode=tavern&step=confirm', async (page) => {
      await page.getByRole('button', { name: /^More/ }).click();
    }],
    ['ConfigPhoneTavernSaving', 'mode=tavern&step=saving'],
    ['ConfigPhoneTavernFailed', 'mode=tavern&step=failed'],
  ];
  for (const [board, query, setup] of boards) {
    test(`matches the ${board} board`, async ({ page }) => {
      await page.goto(`${fixture.origin}/?page=1&layout=phone&${query}`);
      await expect(page.getByRole('navigation', { name: 'Tab navigation' })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await setup?.(page);
      await page.waitForTimeout(700);
      await expectFlatAndStill(page);
      if (shots) await page.screenshot({ path: `${shots}/${board}.png` });
    });
  }

  test('the map fills a page that never scrolls, under the status line, the dock and the tab bar', async ({ page }) => {
    await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=file`);
    const map = page.getByRole('group', { name: 'Configuration map' });
    await expect(map.getByRole('button', { name: '182 MODs need only 道源核心, group' })).toBeAttached();
    await expect(page.getByRole('button', { name: /^Open checks: 2 conflicts/ })).toBeVisible();
    await expect(page.locator('.c-mobile-topbar__status')).toContainText('林婉儿.json');
    await expect(page.getByRole('toolbar', { name: 'Page actions' }).getByRole('button', { name: 'Replace JSON file' })).toBeVisible();
    // The canvas draws no view controls: Fit view sits in the shell's float slot, on the ⋯ axis.
    await expect(page.getByRole('group', { name: 'View controls' })).toHaveCount(0);
    expect(await covered(page.getByRole('button', { name: 'Fit view' }))).toBeNull();
    await expectFlatAndStill(page);
    for (const theme of ['dark', 'light']) {
      await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
      await page.waitForTimeout(200);
      if (shots) await page.screenshot({ path: `${shots}/phone-overview-${theme}.png` });
    }
  });

  test('an item rises at half height, pulls up to its entries, and leaves the map controls clear', async ({ page }) => {
    await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=file`);
    const map = page.getByRole('group', { name: 'Configuration map' });
    await map.getByRole('button', { name: /^青云宗扩展, MOD, / }).click();
    // The sheet is named by its title, the selection.
    const sheet = page.getByRole('dialog', { name: '青云宗扩展' });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('heading', { name: '青云宗扩展' })).toBeVisible();
    await page.waitForTimeout(600);
    if (shots) await page.screenshot({ path: `${shots}/phone-item-half.png` });
    await expect(page.locator('[class*="focusChip"]')).toContainText('青云宗扩展 · ');
    // The focus chip starts inside the map, not scrolled past its edge.
    const chip = await page.locator('[class*="focusChip"]').boundingBox();
    expect(chip?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect(await page.locator('[class*="canvas"]').first().evaluate((element) => element.scrollLeft)).toBe(0);
    const half = await sheet.evaluate((element) => element.getBoundingClientRect().height);
    expect(half).toBeLessThan(560);
    // Fit view leaves the float slot while a sheet is open.
    await expect(page.locator('button[aria-label="Fit view"]')).toHaveCount(0);
    // Dock and tab bar float over the sheet's clear foot.
    expect(await covered(page.locator('[aria-label="Page actions"] button'))).toBeNull();
    expect(await covered(page.locator('.c-mobile-tabbar a').first())).toBeNull();
    // The map still selects under the half sheet: another item takes the sheet.
    await page.locator('[aria-label^="灵兽图鉴, "]').click();
    await expect(page.getByRole('dialog', { name: '灵兽图鉴' })).toBeVisible();
    await page.locator('[aria-label^="青云宗扩展, MOD, "]').click();
    await expectFlatAndStill(page);
    if (shots) await page.screenshot({ path: `${shots}/phone-item-half.png` });
    await sheet.getByRole('button', { name: 'Raise the sheet to show entries' }).click();
    await page.waitForTimeout(300);
    expect(await sheet.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThan(half + 100);
    if (shots) await page.screenshot({ path: `${shots}/phone-item-full.png` });
    await sheet.getByRole('button', { name: 'Close 青云宗扩展' }).click();
    await expect(sheet).toBeHidden();
  });

  test('Checks and Adjustments open from the status line with their actions in the header', async ({ page }) => {
    await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=tavern&step=loaded`);
    await page.getByRole('button', { name: /^Open checks: / }).click();
    const sheet = page.getByRole('dialog', { name: 'Checks and adjustments' });
    await expect(sheet).toBeVisible();
    // Each tab carries its own actions: Auto-resolve over Checks, Undo and Reset all over Adjustments.
    await expect(sheet.getByRole('button', { name: 'Auto-resolve' })).toBeVisible();
    await expect(sheet.getByRole('button', { name: /^Undo/ })).toHaveCount(0);
    await expect(sheet.getByText('Character scripts are off in Tavern Helper')).toBeVisible();
    await page.waitForTimeout(600);
    await expectFlatAndStill(page);
    if (shots) await page.screenshot({ path: `${shots}/phone-checks.png` });
    await sheet.getByRole('tab', { name: /^Adjustments/ }).click();
    await expect(sheet.getByRole('button', { name: /^Undo/ })).toBeVisible();
    await expect(sheet.getByRole('button', { name: /^Reset all/ })).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Auto-resolve' })).toHaveCount(0);
    if (shots) await page.screenshot({ path: `${shots}/phone-adjustments.png` });
  });

  test('Browse opens category tiles, a tile its windowed list, and Search its own sheet', async ({ page }) => {
    await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=file`);
    await page.getByRole('button', { name: 'Browse' }).click();
    const browse = page.getByRole('dialog', { name: 'Browse' });
    await expect(browse.getByRole('button', { name: /^MOD, / })).toBeVisible();
    await page.waitForTimeout(600);
    if (shots) await page.screenshot({ path: `${shots}/phone-browse.png` });
    await browse.getByRole('button', { name: /^MOD, / }).click();
    await expect(browse.getByRole('region', { name: 'MOD' })).toBeVisible();
    await expect(browse.getByRole('list', { name: 'MOD' })).toBeVisible();
    await page.waitForTimeout(300);
    if (shots) await page.screenshot({ path: `${shots}/phone-category.png` });
    await browse.getByRole('button', { name: 'Browse' }).click();
    await expect(browse.getByRole('button', { name: /^MOD, / })).toBeVisible();
    await browse.getByRole('button', { name: 'Close Browse' }).click();
    await expect(browse).toBeHidden();

    // Search takes the top bar: the shell's field and Cancel, with the results filling the page under it.
    await page.getByRole('button', { name: /^Search 312 items/ }).click();
    await expect(page.getByRole('banner').getByRole('searchbox', { name: 'Search items, groups and entries' })).toBeFocused();
    await page.keyboard.type('青云');
    const search = page.getByRole('listbox', { name: 'Search results' });
    await expect(search.getByRole('option').first()).toBeVisible();
    await expectFlatAndStill(page);
    await page.waitForTimeout(400);
    if (shots) await page.screenshot({ path: `${shots}/phone-search.png` });
    await search.getByRole('option', { name: /青云宗扩展/ }).first().click();
    await expect(page.getByRole('dialog', { name: '青云宗扩展' })).toBeVisible();
  });

  test('the ⋯ menu adds Undo, Reset all and Legend before the shell’s own rows', async ({ page }) => {
    await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=tavern&step=confirm`);
    // The ⋯ trigger names its unread notifications, as its badge shows them.
    await page.getByRole('button', { name: 'More, 3 unread notifications' }).click();
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem', { name: /Read again/ })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /^Undo/ })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /^Reset all/ })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /Legend/ })).toBeVisible();
    // The shell's rows: Notifications with its count, and Light mode saying Off instead of drawing a switch.
    await expect(menu.getByRole('menuitem', { name: 'Notifications' })).toContainText('3 unread');
    await expect(menu.getByRole('menuitemcheckbox', { name: 'Light mode' })).toContainText('Off');
    await page.waitForTimeout(300);
    if (shots) await page.screenshot({ path: `${shots}/phone-tavern-menu.png` });
  });

  for (const step of ['read', 'loaded', 'confirm', 'saving', 'failed'] as const) {
    test(`Tavern ${step}: the dock holds the task and the toast spans the width above it`, async ({ page }) => {
      await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=tavern&step=${step}`);
      const dock = page.getByRole('toolbar', { name: 'Page actions' });
      if (step === 'read') await expect(dock.getByRole('button', { name: 'Read character' })).toBeVisible();
      if (step === 'loaded') {
        await expect(dock.getByRole('button', { name: 'Read again' })).toBeVisible();
        await expect(dock.getByRole('button', { name: 'Save' })).toBeVisible();
      }
      if (step === 'confirm') {
        // While a save waits, Read again moves into ⋯.
        await expect(dock.getByRole('button', { name: 'Read again' })).toHaveCount(0);
        await expect(dock.getByRole('button', { name: 'Confirm save' })).toBeVisible();
      }
      if (step === 'confirm' || step === 'saving' || step === 'failed') {
        const toast = page.locator('.c-toaster__toast').first();
        await expect(toast).toBeVisible();
        await page.waitForTimeout(500);
        if (shots) await page.screenshot({ path: `${shots}/phone-tavern-${step}.png` });
        const [toastBox, dockBox] = await Promise.all([toast.boundingBox(), dock.boundingBox()]);
        expect(toastBox && dockBox && toastBox.y + toastBox.height <= dockBox.y + 1).toBe(true);
        expect(toastBox && toastBox.width >= 390 - 2 * 16 - 1).toBe(true);
      }
      await page.waitForTimeout(500);
      await expectFlatAndStill(page);
      if (shots) await page.screenshot({ path: `${shots}/phone-tavern-${step}.png` });
    });
  }

  test('before a card is read the dock holds Select JSON file', async ({ page }) => {
    await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=empty`);
    await expect(page.getByRole('toolbar', { name: 'Page actions' }).getByRole('button', { name: 'Select JSON file' })).toBeVisible();
    await expect(page.locator('.c-mobile-topbar__status')).toContainText('No file selected');
    await expectFlatAndStill(page);
    if (shots) await page.screenshot({ path: `${shots}/phone-empty.png` });
  });
});
