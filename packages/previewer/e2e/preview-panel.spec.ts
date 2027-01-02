import { devices, expect, test, type Page } from '@playwright/test';

import {
  compileFixtureStyles,
  startStaticReactSpa,
  type StaticReactSpa,
} from '@daoyuan/config/testing/browser-fixture';
import {
  bounds,
  expectContainedHorizontally,
  expectContained,
  settleAnimations,
} from '@daoyuan/config/testing/browser-geometry';
import { translate, type LocalizedMessages, type MessageParameters } from '@daoyuan/i18n/core';

import { configurationWorkbenchMessages } from '../src/ui/configuration-messages';
import { localPreviewMessages } from '../src/ui/messages';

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

function catalog<Key extends string>(messages: LocalizedMessages<Key>) {
  return (key: Key, parameters?: MessageParameters) => translate(messages, 'en', key, parameters);
}
const preview = catalog(localPreviewMessages);
const workbench = catalog(configurationWorkbenchMessages);
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
const startingWith = (text: string) => new RegExp(`^${escape(text)}`, 'u');

const previewName = preview('preview');
const expandName = preview('expand_preview');
const collapseName = preview('collapse_preview');
const mapName = workbench('map.label');
// The fixture's own controls, tab bar, focus item and outside-action counter.
const outsideActionName = 'Outside action';
const imageActionName = 'Image action';
const tabsName = 'Workshop tabs';
const qingyun = startingWith(`青云宗扩展, ${workbench('group.code.mod')}`);
const outsideActions = (count: number) => `Outside actions: ${count}`;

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
    await expect(page.getByRole('button', { name: collapseName, exact: true })).toBeHidden();
    await page.getByRole('button', { name: outsideActionName, exact: true }).tap();
    await expect(page.getByRole('status').filter({ hasText: outsideActions(1) })).toBeVisible();
    expect(await page.evaluate((): unknown => Reflect.get(window, 'previewTransitionCount'))).toBe(0);
    const tabs = page.getByRole('navigation', { name: tabsName });
    await expect(tabs).toBeVisible();
    await expect(tabs).toBeInViewport();
  });
});

test('an outside image button collapses the preview after a child press and parent release', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1024 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${fixture.origin}/?dismissal&expanded=false`);
  const expand = page.getByRole('button', { name: expandName, exact: true });
  await expand.click();
  await expect(page.getByRole('button', { name: collapseName, exact: true })).toBeVisible();

  const action = page.getByRole('button', { name: imageActionName, exact: true });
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
  await expect(page.getByRole('status').filter({ hasText: outsideActions(1) })).toBeVisible();
  // The action ran first; the dock still collapses even though the pressed image is not in the
  // click's composed path.
  await expect(expand).toBeVisible();
});

for (const button of ['middle', 'right'] as const) {
  test(`an outside ${button} press collapses the preview immediately`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${fixture.origin}/?dismissal&expanded=false`);
    await page.getByRole('button', { name: expandName, exact: true }).click();
    await expect(page.getByRole('button', { name: collapseName, exact: true })).toBeVisible();

    const outside = page.getByRole('button', { name: outsideActionName, exact: true });
    const outsideBox = await outside.boundingBox();
    if (!outsideBox) throw new Error('Outside action is unavailable');
    // The expanded sticky dock can cover the control's center; press its exposed top-left corner.
    const point = { x: outsideBox.x + 4, y: outsideBox.y + 4 };
    expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.textContent, point))
      .toBe(outsideActionName);
    // Middle/right presses emit auxclick/contextmenu, never click: Radix must dismiss on pointerdown.
    await page.mouse.click(point.x, point.y, { button });
    await expect(page.getByRole('button', { name: expandName, exact: true })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: outsideActions(0) })).toBeVisible();
  });
}

test('a short page keeps both preview states and its page action reachable', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${fixture.origin}/?dismissal&expanded=false`);
  const outside = page.getByRole('button', { name: outsideActionName, exact: true });
  const expand = page.getByRole('button', { name: expandName, exact: true });
  await expect(expand).toBeInViewport();
  await expand.click();
  const collapse = page.getByRole('button', { name: collapseName, exact: true });
  await expect(collapse).toBeInViewport();
  await outside.click();
  await expect(page.getByRole('status').filter({ hasText: outsideActions(1) })).toBeVisible();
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
    const dock = page.getByRole('region', { name: previewName, exact: true });
    const map = dock.getByRole('group', { name: mapName });
    await expect(map.getByRole('button', { name: qingyun })).toBeVisible();

    // Centred in the main column with a gutter on each side, inside the screen, without sideways scroll.
    const box = await bounds(dock);
    const column = await dock.evaluate((element) => {
      // The dock's 100% is its parent's content box, the main column beside any page sidebar.
      const parent = element.parentElement!;
      const rect = parent.getBoundingClientRect();
      const style = getComputedStyle(parent);
      const left = rect.left + Number.parseFloat(style.paddingLeft);
      return { x: left, y: rect.top, width: parent.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight), height: rect.height };
    });
    await expectContainedHorizontally(box, column);
    // A gutter at the dock's end; a capped dock leaves the rest of the column before it.
    const endGutter = column.x + column.width - box.x - box.width;
    expect(endGutter, 'a gutter after the dock').toBeGreaterThan(0);
    expect(box.x - column.x, 'at least as wide a gutter before it').toBeGreaterThanOrEqual(endGutter - 1);
    await expect(dock).toBeInViewport({ ratio: 1 });
    expect(await dock.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);

    // The narrower boards: the browse rail folded to its category counts with no control of its own, the
    // inspector beside the map at the dock's end.
    await expect(dock.getByRole('complementary', { name: workbench('rail.title') })).toHaveAttribute('data-expanded', 'false');
    await expect(dock.getByRole('complementary', { name: workbench('rail.title') }).getByRole('button', { name: /browse/iu })).toHaveCount(0);
    const inspector = await bounds(dock.getByRole('region', { name: workbench('inspector.label') }));
    await expectContained(inspector, box);
    expect((await bounds(map)).x + (await bounds(map)).width, 'the map ends where the inspector starts').toBeLessThanOrEqual(inspector.x + 1);
    expect(inspector.width, 'the map keeps the larger share').toBeLessThan((await bounds(map)).width);
    await expect(dock.getByRole('tab', { name: startingWith(workbench('inspector.checks')) })).toHaveAttribute('aria-selected', 'true');
    // The fixture's 312 items in 15 nodes.
    await expect(dock.getByText(workbench('map.metaOverview', { items: 312, nodes: 15, action: '\0' }).split('\0')[0]!, { exact: false }))
      .toBeVisible();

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
    await map.getByRole('button', { name: qingyun }).click();
    await expect(dock.getByRole('tab', { name: startingWith(workbench('inspector.details')) })).toHaveAttribute('aria-selected', 'true');
    await expect(dock.getByRole('heading', { level: 3, name: /^青云宗扩展/ })).toBeVisible();
    if (shots) {
      for (const theme of ['dark', 'light']) {
        await setTheme(page, theme);
        await settleAnimations(page);
        await page.screenshot({ path: `${shots}/dock-item-${viewport.width}-${theme}.png` });
      }
    }
  });
}

test('the frame carries the command bar\'s verdict and adjustment actions', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${fixture.origin}/?configuration&expanded=false`);
  const dock = page.getByRole('region', { name: previewName, exact: true });
  // Collapsed, the frame keeps its status and actions; the verdict waits for the workbench.
  const autoResolve = preview('resolve_automatically');
  const actionRequired = dock.getByText(preview('action_required'), { exact: true });
  const conflictDescription = dock.getByText(preview('overlay.conflict.description'), { exact: true });
  await expect(dock.getByRole('button', { name: autoResolve, exact: true })).toBeVisible();
  // The fixture carries three undo steps over four changed items.
  await expect(dock.getByRole('button', { name: preview('undo_adjustment_value_undo_steps_available', { value1: 3 }), exact: true }))
    .toBeVisible();
  await expect(dock.getByRole('button', { name: preview('reset_all_adjustments_value_changes', { value1: 4 }), exact: true }))
    .toBeVisible();
  const openChecks = startingWith(workbench('verdict.open', { title: '\0', description: '' }).split('\0')[0]!);
  await expect(dock.getByRole('button', { name: openChecks })).toHaveCount(0);
  await expect(actionRequired).toBeVisible();
  await expect(conflictDescription).toBeVisible();

  await dock.getByRole('button', { name: expandName, exact: true }).click();
  const verdict = dock.getByRole('button', {
    name: startingWith(workbench('verdict.open', { title: preview('overlay.conflict.title'), description: '' })),
  });
  await expect(verdict).toBeVisible();
  // Expanded, the verdict pill carries the status alone, as on the page's command bar.
  await expect(actionRequired).toHaveCount(0);
  await expect(conflictDescription).toHaveCount(0);
  await dock.getByRole('group', { name: mapName }).getByRole('button', { name: qingyun }).click();
  await expect(dock.getByRole('tab', { name: startingWith(workbench('inspector.details')) })).toHaveAttribute('aria-selected', 'true');
  await verdict.click();
  await expect(dock.getByRole('tab', { name: startingWith(workbench('inspector.checks')) })).toHaveAttribute('aria-selected', 'true');

  await dock.getByRole('button', { name: autoResolve, exact: true }).first().click();
  // The fixture's conflict and missing requirement outlive the repair.
  await expect(dock.getByRole('status').filter({ hasText: preview('repair.appliedRemaining', { count: 2 }) })).toBeVisible();
});

test('Escape closes the dock\'s search before the dock, then returns to its toggle', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${fixture.origin}/?configuration`);
  const dock = page.getByRole('region', { name: previewName, exact: true });
  await expect(dock.getByRole('group', { name: mapName })).toBeVisible();
  await page.keyboard.press('/');
  const search = dock.getByRole('combobox', { name: workbench('search.label') });
  await expect(search).toBeFocused();
  await page.keyboard.type('青云');
  await expect(search).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(search).toHaveAttribute('aria-expanded', 'false');
  await expect(dock.getByRole('button', { name: collapseName, exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dock.getByRole('button', { name: expandName, exact: true })).toBeFocused();
});

test('the legend and minimap open inside a short dock at 1024×768', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${fixture.origin}/?configuration`);
  const dock = page.getByRole('region', { name: previewName, exact: true });
  const controls = dock.getByRole('group', { name: workbench('map.controls') });
  for (const name of [workbench('map.legend'), workbench('map.minimap')]) {
    await controls.getByRole('button', { name, exact: true }).click();
    const dialog = dock.getByRole('dialog', { name, exact: true });
    await expect(dialog).toBeInViewport({ ratio: 1 });
    const [panel, map] = await Promise.all([bounds(dialog), bounds(dock.getByRole('group', { name: mapName }))]);
    expect(panel.y, `${name} opens inside the map`).toBeGreaterThanOrEqual(map.y);
    await controls.getByRole('button', { name, exact: true }).click();
    await expect(dialog).toBeHidden();
  }
});
