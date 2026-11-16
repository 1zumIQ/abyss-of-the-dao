import { devices, expect, test, type Page } from '@playwright/test';

import {
  compileFixtureStyles,
  startStaticReactSpa,
  type StaticReactSpa,
} from '@daoyuan/config/testing/browser-fixture';

let fixture: StaticReactSpa;

test.beforeAll(async () => {
  const stylesheet = new URL('./styles.css', import.meta.url);
  fixture = await startStaticReactSpa({
    directory: new URL('./fixtures/preview-panel/', import.meta.url),
    conditions: ['cloudflare', 'style'],
    compiledStyles: await compileFixtureStyles(stylesheet),
  });
});

test.afterAll(async () => { await fixture?.close(); });

test.describe('mobile preview', () => {
  // `defaultBrowserType` is worker-scoped and cannot be overridden inside a describe group.
  test.use({
    viewport: devices['Pixel 7'].viewport,
    deviceScaleFactor: devices['Pixel 7'].deviceScaleFactor,
    isMobile: devices['Pixel 7'].isMobile,
    hasTouch: devices['Pixel 7'].hasTouch,
  });

  test('a hidden expanded mobile preview leaves outside taps and the tab bar intact', async ({ page }) => {
    await page.addInitScript(() => {
      const original = document.startViewTransition.bind(document);
      let transitions = 0;
      Object.defineProperty(window, 'previewTransitionCount', { get: () => transitions });
      document.startViewTransition = (...args) => {
        transitions += 1;
        return original(...args);
      };
    });
    await page.goto(`${fixture.origin}/?dismissal`);
    await expect(page.getByRole('button', { name: 'Collapse preview', exact: true })).toBeHidden();
    await page.getByRole('button', { name: 'Outside action', exact: true }).tap();
    await expect(page.getByRole('status').filter({ hasText: 'Outside actions: 1' })).toBeVisible();
    expect(await page.evaluate((): unknown => Reflect.get(window, 'previewTransitionCount'))).toBe(0);
    const tabs = page.getByRole('navigation', { name: 'Workshop tabs' });
    await expect(tabs).toBeVisible();
    await expect(tabs).toBeInViewport();
  });
});

test('an outside image button collapses the preview after a child press and parent release', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1024 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${fixture.origin}/?dismissal&expanded=false`);
  const expand = page.getByRole('button', { name: 'Expand preview', exact: true });
  await expand.click();
  await expect(page.getByRole('button', { name: 'Collapse preview', exact: true })).toBeVisible();

  const action = page.getByRole('button', { name: 'Image action', exact: true });
  const actionBox = await action.boundingBox();
  const imageBox = await action.locator('img').boundingBox();
  if (!actionBox || !imageBox) throw new Error('Outside image control geometry is unavailable');
  expect(actionBox.width).toBeGreaterThan(imageBox.width);
  const pressX = imageBox.x + imageBox.width / 2;
  const pressY = imageBox.y + imageBox.height / 2;
  const releaseX = actionBox.x + actionBox.width - 8;
  // Guard the gesture itself: Chromium retargets the click to the common ancestor button only when
  // the press really lands on the child and the release really leaves it.
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName, { x: pressX, y: pressY }))
    .toBe('IMG');
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName, { x: releaseX, y: pressY }))
    .toBe('BUTTON');

  await page.mouse.move(pressX, pressY);
  await page.mouse.down();
  await page.mouse.move(releaseX, pressY, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByRole('status').filter({ hasText: 'Outside actions: 1' })).toBeVisible();
  // The action ran first; the dock still collapses even though the pressed image is not in the
  // click's composed path.
  await expect(expand).toBeVisible();
});

for (const button of ['middle', 'right'] as const) {
  test(`an outside ${button} press collapses the preview immediately`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${fixture.origin}/?dismissal&expanded=false`);
    await page.getByRole('button', { name: 'Expand preview', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Collapse preview', exact: true })).toBeVisible();

    const outside = page.getByRole('button', { name: 'Outside action', exact: true });
    const outsideBox = await outside.boundingBox();
    if (!outsideBox) throw new Error('Outside action is unavailable');
    // The expanded sticky dock can cover the control's center; press its exposed top-left corner.
    const point = { x: outsideBox.x + 4, y: outsideBox.y + 4 };
    expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.textContent, point))
      .toBe('Outside action');
    // Middle/right presses emit auxclick/contextmenu, never click: Radix must dismiss on pointerdown.
    await page.mouse.click(point.x, point.y, { button });
    await expect(page.getByRole('button', { name: 'Expand preview', exact: true })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Outside actions: 0' })).toBeVisible();
  });
}

test('a short page keeps both preview states and its page action reachable', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${fixture.origin}/?dismissal&expanded=false`);
  const outside = page.getByRole('button', { name: 'Outside action', exact: true });
  const expand = page.getByRole('button', { name: 'Expand preview', exact: true });
  await expect(expand).toBeInViewport();
  await expand.click();
  const collapse = page.getByRole('button', { name: 'Collapse preview', exact: true });
  await expect(collapse).toBeInViewport();
  await outside.click();
  await expect(page.getByRole('status').filter({ hasText: 'Outside actions: 1' })).toBeVisible();
  await expect(expand).toBeInViewport();
  await expand.focus();
  await page.keyboard.press('Enter');
  await expect(collapse).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(expand).toBeFocused();
});

// The dock holds the configuration page's own workbench; its layout follows the dock's width, not the viewport's.
const dockViewports = [
  { width: 1600, height: 1000 },
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 1024, height: 768 },
];
const shots = process.env.PREVIEW_DOCK_SHOTS;

async function setTheme(page: Page, theme: string) {
  await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
}

for (const viewport of dockViewports) {
  test(`the dock lays the configuration workbench out from its own width at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${fixture.origin}/?configuration`);
    const dock = page.getByRole('region', { name: 'Preview', exact: true });
    const map = dock.getByRole('group', { name: 'Configuration map' });
    await expect(map.getByRole('button', { name: /^青云宗扩展, MOD/ })).toBeVisible();

    // About 75rem by 50rem, inside the gutters and clear of the header, without sideways scroll.
    const box = await dock.boundingBox();
    if (!box) throw new Error('The dock has no bounds');
    const gutter = Math.min(32, Math.max(16, viewport.width * 0.03));
    // The dock's 100% is its parent's content width, the main column beside any page sidebar.
    const parentWidth = await dock.evaluate((element) => {
      const parent = element.parentElement;
      if (!parent) return 0;
      const style = getComputedStyle(parent);
      return parent.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
    });
    expect(box.width).toBeCloseTo(Math.min(1200, parentWidth - 2 * gutter), 0);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    expect(box.height).toBeLessThanOrEqual(800);
    expect(await dock.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);

    // The narrower boards: the browse rail folded to its category counts with no control of its own, a 344px
    // inspector beside the map.
    await expect(dock.getByRole('complementary', { name: 'Browse' })).toHaveAttribute('data-expanded', 'false');
    await expect(dock.getByRole('complementary', { name: 'Browse' }).getByRole('button', { name: /browse/iu })).toHaveCount(0);
    const inspector = await dock.getByRole('region', { name: 'Inspector' }).boundingBox();
    expect(inspector?.width).toBeCloseTo(344, 0);
    await expect(dock.getByRole('tab', { name: /^Checks/ })).toHaveAttribute('aria-selected', 'true');
    await expect(dock.getByText('312 items in 15 nodes', { exact: false })).toBeVisible();

    for (const theme of ['dark', 'light']) {
      await setTheme(page, theme);
      // Flat colour only: no gradient fills and no glow text shadows; the canvas's dot grid is the one pattern.
      const decorated = await dock.evaluate((element) => [element, ...element.querySelectorAll('*')].flatMap((node) => {
        const style = getComputedStyle(node);
        const dotGrid = style.backgroundImage.startsWith('radial-gradient') && style.backgroundSize === '22px 22px';
        return [
          ...(style.backgroundImage.includes('gradient') && !dotGrid ? [`${node.className}: ${style.backgroundImage}`] : []),
          ...(style.textShadow === 'none' ? [] : [`${node.className}: text-shadow ${style.textShadow}`]),
        ];
      }));
      expect(decorated).toEqual([]);
      if (shots) await page.screenshot({ path: `${shots}/dock-checks-${viewport.width}-${theme}.png` });
    }

    await setTheme(page, 'dark');
    await map.getByRole('button', { name: /^青云宗扩展, MOD/ }).click();
    await expect(dock.getByRole('tab', { name: /^Details/ })).toHaveAttribute('aria-selected', 'true');
    await expect(dock.getByRole('heading', { level: 3, name: /^青云宗扩展/ })).toBeVisible();
    if (shots) {
      for (const theme of ['dark', 'light']) {
        await setTheme(page, theme);
        await page.waitForTimeout(200);
        await page.screenshot({ path: `${shots}/dock-item-${viewport.width}-${theme}.png` });
      }
    }
  });
}

test('the frame carries the command bar\'s verdict and adjustment actions', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${fixture.origin}/?configuration&expanded=false`);
  const dock = page.getByRole('region', { name: 'Preview', exact: true });
  // Collapsed, the frame keeps its status and actions; the verdict waits for the workbench.
  await expect(dock.getByRole('button', { name: 'Auto-resolve', exact: true })).toBeVisible();
  await expect(dock.getByRole('button', { name: 'Undo (3 steps)', exact: true })).toBeVisible();
  await expect(dock.getByRole('button', { name: 'Reset all (3 changes)', exact: true })).toBeVisible();
  await expect(dock.getByRole('button', { name: /^Open checks/ })).toHaveCount(0);
  await expect(dock.getByText('Action required', { exact: true })).toBeVisible();
  await expect(dock.getByText('Resolve the highlighted conflicts.', { exact: true })).toBeVisible();

  await dock.getByRole('button', { name: 'Expand preview', exact: true }).click();
  const verdict = dock.getByRole('button', { name: 'Open checks: Conflicts found, 2 to resolve · 4 adjustments' });
  await expect(verdict).toBeVisible();
  // Expanded, the verdict pill carries the status alone, as on the page's command bar.
  await expect(dock.getByText('Action required', { exact: true })).toHaveCount(0);
  await expect(dock.getByText('Resolve the highlighted conflicts.', { exact: true })).toHaveCount(0);
  await dock.getByRole('group', { name: 'Configuration map' }).getByRole('button', { name: /^青云宗扩展, MOD/ }).click();
  await expect(dock.getByRole('tab', { name: /^Details/ })).toHaveAttribute('aria-selected', 'true');
  await verdict.click();
  await expect(dock.getByRole('tab', { name: /^Checks/ })).toHaveAttribute('aria-selected', 'true');

  await dock.getByRole('button', { name: 'Auto-resolve', exact: true }).first().click();
  await expect(dock.getByRole('status').filter({ hasText: 'Adjusted automatically.' })).toBeVisible();
});

test('Escape closes the dock\'s search before the dock, then returns to its toggle', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${fixture.origin}/?configuration`);
  const dock = page.getByRole('region', { name: 'Preview', exact: true });
  await expect(dock.getByRole('group', { name: 'Configuration map' })).toBeVisible();
  await page.keyboard.press('/');
  const search = dock.getByRole('combobox', { name: 'Search items, groups and entries' });
  await expect(search).toBeFocused();
  await page.keyboard.type('青云');
  await expect(search).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(search).toHaveAttribute('aria-expanded', 'false');
  await expect(dock.getByRole('button', { name: 'Collapse preview', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dock.getByRole('button', { name: 'Expand preview', exact: true })).toBeFocused();
});

test('the legend and minimap open inside a short dock at 1024×768', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${fixture.origin}/?configuration`);
  const dock = page.getByRole('region', { name: 'Preview', exact: true });
  const controls = dock.getByRole('group', { name: 'View controls' });
  for (const name of ['Legend', 'Minimap']) {
    await controls.getByRole('button', { name, exact: true }).click();
    const dialog = dock.getByRole('dialog', { name, exact: true });
    await expect(dialog).toBeInViewport({ ratio: 1 });
    const [panel, map] = await Promise.all([dialog.boundingBox(), dock.getByRole('group', { name: 'Configuration map' }).boundingBox()]);
    if (!panel || !map) throw new Error(`${name} geometry is unavailable`);
    expect(panel.y).toBeGreaterThanOrEqual(map.y);
    await controls.getByRole('button', { name, exact: true }).click();
    await expect(dialog).toBeHidden();
  }
});
