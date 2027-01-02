import { fileURLToPath } from 'node:url';

import { expect, test, type Locator, type Page } from '@playwright/test';
import { compileFixtureStyles, startStaticReactSpa, type StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';
import {
  bounds,
  expectAbove,
  expectAligned,
  expectContained,
  expectContainedHorizontally,
  expectDisjoint,
  expectNoOverflow,
  expectNoPageOverflow,
  settleAnimations,
  type Box,
} from '@daoyuan/config/testing/browser-geometry';
import { workshopDymodPackageDisplayNameSchemaV1 } from '@daoyuan/domain/dymod/identity-contracts';
import { translate, type Locale, type LocalizedMessages, type MessageParameters } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';

import { configurationWorkbenchMessages } from '../src/ui/configuration-messages';
import { localPreviewGraphMessages } from '../src/ui/graph-messages';
import { localPreviewMessages } from '../src/ui/messages';
import { localPreviewWorkspaceMessages } from '../src/ui/workspace-messages';
import { tavernSnapshotMessages } from '../src/workshop/panel/tavern-snapshot-messages';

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

function catalog<Key extends string>(messages: LocalizedMessages<Key>, locale: Locale = 'en') {
  return (key: Key, parameters?: MessageParameters) => translate(messages, locale, key, parameters);
}
const workbench = catalog(configurationWorkbenchMessages);
const graph = catalog(localPreviewGraphMessages);
const preview = catalog(localPreviewMessages);
const workspace = catalog(localPreviewWorkspaceMessages);
const tavern = catalog(tavernSnapshotMessages);
const ui = catalog(uiMessages);

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
/** A parameter placeholder: `startingWith` matches a name that opens with a message's words before it. */
const slot = '\0';
const startingWith = (message: string) => new RegExp(`^${escape(message.split(slot)[0]!)}`, 'u');

// Fixture data: the card's file, its focus item and neighbour, a second item, the requirement group, the
// search query, the item count and the unread notifications in the shell's ⋯ footer.
const cardFile = '林婉儿.json';
const qingyun = '青云宗扩展';
const sect = '宗门系统';
const bestiary = '灵兽图鉴';
const group = '182 MODs';
const query = '青云';
const unread = 3;
const modCategory = workbench('group.code.mod');
// The longest package name a MOD may publish, as one unbroken word; 青云宗扩展 takes it through the fixture's URL.
const longPackageName = workshopDymodPackageDisplayNameSchemaV1.parse(
  'W'.repeat(workshopDymodPackageDisplayNameSchemaV1.maxLength!),
);
const focusNames = [['long', longPackageName], ['short', qingyun]] as const;

const mapName = workbench('map.label');
const inspectorName = workbench('inspector.label');
const checksTab = startingWith(workbench('inspector.checks'));
const adjustmentsTab = startingWith(workbench('inspector.adjustments'));
const detailsTab = startingWith(workbench('inspector.details'));
const searchName = workbench('search.label');
const browseName = workbench('rail.title');

/** The map; under a phone's modal sheet it leaves the accessibility tree but still takes taps. */
function map(page: Page, includeHidden = false) {
  return page.getByRole('group', { name: mapName, includeHidden });
}
/** A map node, named by its title first. */
function node(page: Page, title: string, includeHidden = false) {
  return map(page, includeHidden).getByRole('button', { name: startingWith(`${title}, `), includeHidden });
}
function groupNode(page: Page) {
  return map(page).getByRole('button', { name: startingWith(`${group} `) });
}

/** The layout viewport, without a scrollbar. */
async function viewport(page: Page): Promise<Box> {
  return page.evaluate(() => ({
    x: 0, y: 0, width: document.documentElement.clientWidth, height: document.documentElement.clientHeight,
  }));
}

async function setTheme(page: Page, theme: string) {
  await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
  await settleAnimations(page);
}

/** Saves the settled page when a shots directory is set, for a side-by-side check with the design boards. */
async function shot(page: Page, name: string) {
  if (!shots) return;
  await settleAnimations(page);
  await page.screenshot({ path: `${shots}/${name}.png` });
}

/** No document scroll, and no gradient fills or glow shadows anywhere on the page or its sheets. */
async function expectFlatAndStill(page: Page) {
  await settleAnimations(page);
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
async function covered(locator: Locator): Promise<string | null> {
  return locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return top && (top === element || element.contains(top)) ? null : (top?.className.toString() ?? 'nothing');
  });
}

/**
 * With an item focused under `name`, the strip over the map keeps the whole name in its text and its way back to
 * the overview whole inside the map, uncovered and focusable; a press there returns to the overview.
 */
async function expectOverviewInReach(page: Page, name: string, back: string) {
  const canvas = map(page, true);
  const strip = canvas.getByRole('status', { includeHidden: true }).filter({ hasText: name });
  const action = strip.getByRole('button', { name: back, includeHidden: true });
  await expect(action).toBeInViewport({ ratio: 1 });
  await expectContained(strip, canvas);
  await expectContained(action, strip);
  await expectNoOverflow(strip);
  expect(await covered(action)).toBeNull();
  await action.focus();
  await expect(action).toBeFocused();
  await action.click();
  await expect(strip).toHaveCount(0);
}

/** The toast layer; a toast stays out of the accessibility tree until it is announced. */
function toasts(page: Page) {
  return page.getByRole('region', { name: ui('notifications'), includeHidden: true });
}

/** The command bar's task slot, which carries no role of its own. */
function commandBarTask(page: Page) {
  return page.locator('[class*="commandBar__task"]');
}

test('the browse rail expands and collapses with visible snapshot motion', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(fixture.origin);
  const rail = page.getByRole('complementary', { name: browseName });
  await expect(rail).toHaveAttribute('data-expanded', 'false');

  for (const expanded of [true, false]) {
    const motion = await page.evaluate(async () => {
      const control = Reflect.get(window, 'configurationRailToggle') as { onToggle(): void };
      const startViewTransition = document.startViewTransition.bind(document);
      let transition: ViewTransition | undefined;
      document.startViewTransition = (callback) => {
        transition = startViewTransition(callback);
        document.startViewTransition = startViewTransition;
        return transition;
      };
      control.onToggle();
      if (!transition) throw new Error('The Browse rail changed without a view transition');
      await transition.ready;
      const snapshotAnimation = (pseudoElement: string) => {
        const animation = document.getAnimations().find((candidate) => (
          candidate.effect instanceof KeyframeEffect
          && candidate.effect.pseudoElement === pseudoElement
        ));
        if (!animation || animation.playState !== 'running' || !(animation.effect instanceof KeyframeEffect)) {
          throw new Error(`The ${pseudoElement} snapshot is not animating`);
        }
        return animation.effect.getKeyframes();
      };
      const [railFrom, railTo] = snapshotAnimation('::view-transition-group(configuration-rail)');
      const [mapFrom, mapTo] = snapshotAnimation('::view-transition-group(configuration-map)');
      const [revealFrom, revealTo] = snapshotAnimation('::view-transition-new(configuration-rail)');
      await transition.finished;
      return { railFrom, railTo, mapFrom, mapTo, revealFrom, revealTo };
    });
    expect(motion.railFrom.width).not.toBe(motion.railTo.width);
    expect(motion.mapFrom.transform).not.toBe(motion.mapTo.transform);
    expect(motion.revealFrom.clipPath).not.toBe(motion.revealTo.clipPath);
    await expect(rail).toHaveAttribute('data-expanded', String(expanded));
  }
});

// A desktop with the browse rail open, a laptop and the 64rem tablet where the rail folds.
for (const size of [{ width: 1600, height: 1000 }, { width: 1280, height: 800 }, { width: 1024, height: 768 }]) {
  test(`the folded overview fits the workbench without page scroll at ${size.width}px`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(fixture.origin);
    await expect(groupNode(page)).toBeVisible();
    for (const theme of ['dark', 'light']) {
      await setTheme(page, theme);
      await expectFlatAndStill(page);
      await shot(page, `overview-${size.width}-${theme}`);
    }
  });
}

test('a group list, focus and search render over the map at 1600px', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto(fixture.origin);
  await groupNode(page).click();
  const list = page.getByRole('dialog', { name: group });
  await expect(list).toBeVisible();
  await shot(page, 'group-list-1600');
  await list.getByRole('button', { name: workbench('list.close', { title: group }) }).click();

  await node(page, qingyun).click();
  await expect(page.getByRole('tab', { name: detailsTab })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: checksTab })).toHaveAttribute('aria-selected', 'false');
  await page.mouse.move(800, 900);
  // Focus draws the whole neighbourhood at full strength; only the overview dims what needs nothing.
  await expect.poll(() => node(page, sect).evaluate((element) => getComputedStyle(element).opacity)).toBe('1');
  await shot(page, 'focus-1600');

  await page.keyboard.press('/');
  await expect(page.getByRole('combobox', { name: searchName })).toBeFocused();
  await page.keyboard.type(query);
  await expect(page.getByRole('listbox', { name: workbench('search.results') })).toBeVisible();
  await shot(page, 'search-1600');
});

test('the inspector tabs move with the arrow keys and carry each tab’s own content', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto(fixture.origin);
  const inspector = page.getByRole('region', { name: inspectorName });
  const tabs = inspector.getByRole('tablist', { name: inspectorName });
  await expect(tabs.getByRole('tab', { name: checksTab })).toHaveAttribute('aria-selected', 'true');
  // Every tab sits inside the bar, on one line.
  for (const tab of await tabs.getByRole('tab').all()) await expectContained(tab, tabs);
  await expect(inspector.getByText(new RegExp(`^${escape(workbench('checks.affected'))} · \\d+$`, 'u'))).toBeVisible();
  // Arrow keys move along the tabs and select as they go.
  await tabs.getByRole('tab', { name: checksTab }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.getByRole('tab', { name: adjustmentsTab })).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.getByRole('tab', { name: adjustmentsTab })).toBeFocused();
  await expect(inspector.getByRole('heading', { name: workspace('diff.group.version-changed') })).toBeVisible();
  await expect(inspector.getByRole('button', { name: startingWith(workbench('adjustments.undo', { count: slot })) }))
    .toBeEnabled();
  for (const theme of ['dark', 'light']) {
    await setTheme(page, theme);
    await shot(page, `adjustments-1600-${theme}`);
  }
  await setTheme(page, 'dark');
  await node(page, qingyun).click();
  await expect(inspector.getByRole('switch').first()).toBeVisible();
  await expect(inspector.getByRole('list', { name: startingWith(workbench('inspector.entries', { count: slot })) }))
    .toBeVisible();
  await page.mouse.move(800, 900);
  for (const theme of ['dark', 'light']) {
    await setTheme(page, theme);
    await shot(page, `details-1600-${theme}`);
  }
  await setTheme(page, 'dark');
  await page.getByRole('button', { name: workbench('map.backToOverview') }).click();
  await groupNode(page).click();
  await page.getByRole('dialog', { name: group })
    .getByRole('button', { name: workbench('list.close', { title: group }) }).click();
  await expect(inspector.getByRole('button', { name: workbench('inspector.openList') })).toBeVisible();
  await shot(page, 'group-1600');
});

test('the expanded core stays inside the desktop map and collapses back to one card', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${fixture.origin}/?builtins=1`);
  const name = graph('node.core');
  const core = node(page, name);
  await expect(core).toHaveAttribute('aria-expanded', 'false');
  await core.click();
  const frame = map(page).getByRole('group', { name: workbench('core.contents', { name }) });
  await frame.getByRole('button', { name: /聚宝乾坤/u }).click();
  await expect(page.getByRole('switch', { name: workbench('bundle.install', { name: '聚宝乾坤' }) })).toBeChecked();
  await settleAnimations(page);
  await expectContained(frame, map(page));
  await expectNoPageOverflow(page);
  await shot(page, 'desktop-core-builtins');
  await frame.getByRole('button', { name: workbench('core.collapse', { name }) }).click();
  await expect(frame).toBeHidden();
  await expect(core).toHaveAttribute('aria-expanded', 'false');
});

test('a text-patched Core entry shows its outcome, its packages and its changes as a line diff', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto(`${fixture.origin}/?textpatch=1`);
  await node(page, '道源核心').click();
  const inspector = page.getByRole('region', { name: inspectorName });
  const row = inspector.getByRole('listitem').filter({ hasText: '世界观总纲' });
  await expect(row).toContainText(workbench('replacement.state.merged'));
  await expect(inspector.getByRole('listitem').filter({ hasText: '白雪' })).toContainText(workbench('replacement.state.conflict'));
  await expect(inspector.getByRole('listitem').filter({ hasText: '境界划分' })).toContainText(workbench('replacement.state.unverified'));
  await expect(inspector.getByRole('listitem').filter({ hasText: '时间与历法' })).toContainText(workbench('replacement.state.needsUpdate'));
  await row.getByRole('button', { name: workbench('replacement.showChanges') }).click();
  const changes = inspector.getByRole('region', { name: workbench('replacement.changesTitle', { owner: 'Core', version: '5.5.0' }) });
  await expect(changes.getByRole('group', { name: 'Line changes' })).toContainText('寒山以北为雪境');
  await page.mouse.move(800, 900);
  for (const theme of ['dark', 'light']) {
    await setTheme(page, theme);
    await shot(page, `textpatch-1600-${theme}`);
  }
});

test('a planned restore of an unpatched Core entry shows what it changes', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto(`${fixture.origin}/?textpatch=1`);
  await node(page, '道源核心').click();
  const inspector = page.getByRole('region', { name: inspectorName });
  const name = '玄天界关键人物';
  await inspector.getByRole('listitem').filter({ hasText: name })
    .getByRole('button', { name: workbench('restore.showChanges') }).click();
  const changes = inspector.getByRole('region', { name: workbench('restore.changesTitle', { name }) });
  await expect(changes.getByRole('group', { name: 'Line changes' })).toContainText('青莲');
  await changes.scrollIntoViewIfNeeded();
  await page.mouse.move(800, 900);
  await setTheme(page, 'dark');
  await shot(page, 'restore-1600-dark');
});

async function expectDesktopBoard(page: Page, name: string) {
  await expectFlatAndStill(page);
  await expectNoPageOverflow(page);
  await shot(page, `board-${name}`);
}

// Reuse each loaded board for its command-bar checks. Only the width comparisons
// need two states in the same test.
test.describe('desktop Tavern command bar', () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  async function openTask(page: Page, step: string, session = 'connected') {
    await page.goto(`${fixture.origin}/?page=1&mode=tavern&step=${step}&session=${session}`);
    const task = commandBarTask(page);
    await expect(task).toBeVisible();
    return task;
  }

  async function checkRuntimeNotice(page: Page) {
    await page.getByRole('tab', { name: checksTab }).click();
    await expect(page.getByText(graph('character_scripts_are_turned_off'))).toBeVisible();
  }

  for (const [idle, busy, board] of [
    ['read', 'reading', 'ConfigDeskTavernRead'],
    ['loaded', 'verifying', 'ConfigDeskTavernLoaded'],
  ] as const) {
    test(`${busy} keeps the ${idle} button width`, async ({ page }) => {
      const measureStep = async (step: typeof idle | typeof busy) => {
        const task = await openTask(page, step);
        if (step === idle) await expectDesktopBoard(page, board);
        const read = task.getByRole('button').first();
        // Wider fallback fonts can make the idle label exceed the button's minimum width.
        if (idle === 'read') await read.evaluate(button => { button.style.letterSpacing = '0.12em'; });
        const { width } = await bounds(read);
        if (step === 'loaded') await checkRuntimeNotice(page);
        await expectFlatAndStill(page);
        await shot(page, `tavern-${step}-1600`);
        return width;
      };
      const before = await measureStep(idle);
      expect(await measureStep(busy)).toBe(before);
    });
  }

  test('confirmation shows the adjustments and the runtime notice', async ({ page }) => {
    const task = await openTask(page, 'confirm');
    await expect(task.getByRole('button', { name: tavern('cancel_apply') })).toBeVisible();
    await expect(task.getByRole('button', { name: tavern('confirm_apply_to_sillytavern') })).toBeEnabled();
    await expect(page.getByText(tavern('prepared.summary', {
      changes: tavern('diff.summary.counts', { adjustments: 4, entries: 14 }),
    }))).toBeVisible();
    await checkRuntimeNotice(page);
    await expectFlatAndStill(page);
    await shot(page, 'tavern-confirm-1600');
    await page.getByRole('tab', { name: adjustmentsTab }).click();
    await page.getByRole('button', { name: workbench('map.legend') }).click();
    await expect(page.getByRole('dialog', { name: workbench('map.legend') })).toBeVisible();
    await expectDesktopBoard(page, 'ConfigDeskTavern');
  });

  test('saving disables apply and asks to keep Tavern open', async ({ page }) => {
    const task = await openTask(page, 'saving');
    await expect(page.getByText(tavern('writing_to_sillytavern_keep_tavern_open'))).toBeVisible();
    await expect(task.getByRole('button', { name: tavern('applying_to_sillytavern') })).toBeDisabled();
    await expectFlatAndStill(page);
    await shot(page, 'tavern-saving-1600');
    await page.getByRole('tab', { name: adjustmentsTab }).click();
    await expectDesktopBoard(page, 'ConfigDeskTavernSaving');
  });

  test('a failed save offers to copy failure details', async ({ page }) => {
    await openTask(page, 'failed');
    await expect(toasts(page).getByRole('button', { name: tavern('copy_failure_details'), includeHidden: true })).toBeVisible();
    await expectDesktopBoard(page, 'ConfigDeskTavernFailed');
    await shot(page, 'tavern-failed-1600');
  });

  for (const session of ['connecting', 'expired'] as const) {
    test(`the task is disabled while the session is ${session}`, async ({ page }) => {
      const task = await openTask(page, 'loaded', session);
      await expect(task.getByRole('button', {
        name: tavern(session === 'connecting' ? 'connecting' : 'session_expired'),
      })).toBeDisabled();
      if (session === 'connecting') await expectDesktopBoard(page, 'ConfigDeskTavernConnecting');
      await shot(page, `tavern-${session}-1600`);
    });
  }
});

test('the tablet file controls fit with the browse rail folded', async ({ page }) => {
  await page.setViewportSize({ width: 641, height: 1024 });
  await page.goto(`${fixture.origin}/?page=1&mode=file`);
  const browse = page.getByRole('complementary', { name: browseName });
  await expect(browse.getByRole('button', { name: startingWith(searchName) })).toBeVisible();
  await expect(page.getByRole('main').getByText(workspace('replace_json_file'), { exact: true })).toBeInViewport({ ratio: 1 });
  await expectFlatAndStill(page);
  await shot(page, 'tablet-641');
});

test('the tablet workbench keeps the Tavern confirmation on screen', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto(`${fixture.origin}/?page=1&mode=tavern&step=confirm`);
  await expect(page.getByRole('button', { name: tavern('confirm_apply_to_sillytavern') }))
    .toBeInViewport({ ratio: 1 });
  await expectNoPageOverflow(page);
});

// A laptop, where a long name once pushed the strip and its way back past the map's clipped edge.
for (const [length, name] of focusNames) {
  test(`a ${length} package name keeps the way back to the overview inside the map at 1280px`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${fixture.origin}/?page=1&mode=file&qingyun=${encodeURIComponent(name)}`);
    await node(page, name).click();
    await expectOverviewInReach(page, name, workbench('map.backToOverview'));
  });
}

/** Focus 青云宗扩展 from the map, with its details loaded. */
async function focusQingyun(page: Page) {
  await node(page, qingyun).click();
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
  arrange?(page: Page): Promise<void>;
}>[] = [
  { name: 'ConfigDesk', query: 'mode=file' },
  { name: 'ConfigDeskFocus', query: 'mode=file', arrange: focusQingyun },
  {
    name: 'ConfigDeskSearch',
    query: 'mode=file',
    arrange: async (page) => {
      await page.keyboard.press('/');
      await page.keyboard.type(query);
      await expect(page.getByRole('listbox', { name: workbench('search.results') })).toBeVisible();
    },
  },
  {
    name: 'ConfigDeskCategory',
    query: 'mode=file',
    arrange: async (page) => {
      await page.getByRole('complementary', { name: browseName }).getByRole('button', { name: startingWith(modCategory) }).first().click();
      await expect(page.getByRole('dialog', { name: startingWith(modCategory) })).toBeVisible();
    },
  },
  { name: 'ConfigDeskLaptop', query: 'mode=file', viewport: { width: 1280, height: 800 }, arrange: focusQingyun },
  { name: 'ConfigDeskTablet', query: 'mode=file', viewport: { width: 1024, height: 768 } },
  { name: 'ConfigDeskEmpty', query: 'mode=empty' },
  { name: 'ConfigDeskLight', query: 'mode=file', theme: 'light', arrange: focusQingyun },
];

for (const board of boards) {
  test(`board ${board.name} draws flat at ${board.viewport?.width ?? 1600}px`, async ({ page }) => {
    await page.setViewportSize(board.viewport ?? { width: 1600, height: 1000 });
    await page.goto(`${fixture.origin}/?page=1&${board.query}`);
    if (board.theme) await setTheme(page, board.theme);
    await expect(page.locator('[class*="commandBar_"]').first()).toBeVisible();
    await board.arrange?.(page);
    await expectDesktopBoard(page, board.name);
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

  const openChecks = startingWith(workbench('phone.status.open', { state: slot }));
  const phoneSearch = startingWith(workbench('phone.search', { count: slot }));
  const moreMenu = workbench('phone.menu.more', { count: unread });
  // While a modal sheet is open the shell's bars leave the accessibility tree but stay on screen.
  const dock = (page: Page, locale: Locale = 'en') => page.getByRole('toolbar', { name: catalog(uiMessages, locale)('pageActions'), includeHidden: true });
  const tabBar = (page: Page) => page.getByRole('navigation', { name: ui('tabNavigation'), includeHidden: true });
  const sheetFor = (page: Page, title: string) => page.getByRole('dialog', { name: title });

  // One shot per design board (ConfigPhone*.dc.html), at the board's 390×844, named as the board.
  const phoneBoards: ReadonlyArray<readonly [string, string, ((page: Page) => Promise<void>)?]> = [
    ['ConfigPhone', 'mode=file'],
    ['ConfigPhoneLight', 'mode=file', async (page) => { await setTheme(page, 'light'); }],
    ['ConfigPhoneNode', 'mode=file', async (page) => {
      await node(page, qingyun).click();
      await expect(sheetFor(page, qingyun).getByRole('switch').first()).toBeVisible();
    }],
    ['ConfigPhoneEntries', 'mode=file', async (page) => {
      await node(page, qingyun).click();
      const sheet = sheetFor(page, qingyun);
      await sheet.getByRole('button', { name: workbench('phone.raise') }).click();
      await sheet.getByRole('tab', { name: startingWith(workbench('search.scope.entry')) }).click();
    }],
    ['ConfigPhoneChecks', 'mode=file', async (page) => {
      await page.getByRole('button', { name: openChecks }).click();
      await expect(page.getByRole('dialog', { name: workbench('phone.sheet.checks') })).toBeVisible();
    }],
    ['ConfigPhoneMenu', 'mode=file', async (page) => {
      await page.getByRole('button', { name: moreMenu }).click();
      await expect(page.getByRole('menu')).toBeVisible();
    }],
    ['ConfigPhoneSearch', 'mode=file', async (page) => {
      await page.getByRole('button', { name: phoneSearch }).click();
      await expect(page.getByRole('searchbox', { name: searchName })).toBeFocused();
      await page.keyboard.type(query);
    }],
    ['ConfigPhoneBrowse', 'mode=file', async (page) => {
      await page.getByRole('button', { name: browseName }).click();
      await expect(sheetFor(page, browseName)).toBeVisible();
    }],
    ['ConfigPhoneCategory', 'mode=file', async (page) => {
      await page.getByRole('button', { name: browseName }).click();
      await sheetFor(page, browseName).getByRole('button', { name: startingWith(`${modCategory}, `) }).click();
    }],
    ['ConfigPhoneEmpty', 'mode=empty'],
    ['ConfigPhoneTavern', 'mode=tavern&step=confirm'],
    ['ConfigPhoneTavernConnecting', 'mode=tavern&step=read&session=connecting'],
    ['ConfigPhoneTavernRead', 'mode=tavern&step=read'],
    ['ConfigPhoneTavernLoaded', 'mode=tavern&step=loaded'],
    ['ConfigPhoneTavernMenu', 'mode=tavern&step=confirm', async (page) => {
      await page.getByRole('button', { name: moreMenu }).click();
      await expect(page.getByRole('menu')).toBeVisible();
    }],
    ['ConfigPhoneTavernSaving', 'mode=tavern&step=saving'],
    ['ConfigPhoneTavernFailed', 'mode=tavern&step=failed'],
  ];
  for (const [board, boardQuery, setup] of phoneBoards) {
    test(`matches the ${board} board`, async ({ page }) => {
      await page.goto(`${fixture.origin}/?page=1&layout=phone&${boardQuery}`);
      await expect(page.getByRole('navigation', { name: ui('tabNavigation') })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await setup?.(page);
      await expectFlatAndStill(page);
      await shot(page, board);
    });
  }

  test('the map fills a page that never scrolls, under the status line, the dock and the tab bar', async ({ page }) => {
    await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=file`);
    await expect(groupNode(page)).toBeAttached();
    await expect(page.getByRole('button', { name: openChecks })).toBeVisible();
    await expect(page.getByRole('banner').getByRole('status')).toContainText(cardFile);
    await expect(dock(page).getByRole('button', { name: workspace('replace_json_file') })).toBeVisible();
    // The canvas draws no view controls: Fit view sits in the shell's float slot, on the ⋯ axis.
    await expect(page.getByRole('group', { name: workbench('map.controls') })).toHaveCount(0);
    expect(await covered(page.getByRole('button', { name: workbench('map.fit') }))).toBeNull();
    await expectFlatAndStill(page);
    for (const theme of ['dark', 'light']) {
      await setTheme(page, theme);
      await shot(page, `phone-overview-${theme}`);
    }
  });

  async function openCore(page: Page, locale: Locale = 'en') {
    const t = catalog(configurationWorkbenchMessages, locale);
    const name = catalog(localPreviewGraphMessages, locale)('node.core');
    await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=tavern&step=loaded&builtins=1${locale === 'zh' ? '&zh=1' : ''}`);
    await setTheme(page, 'light');
    const canvas = page.getByRole('group', { name: t('map.label') });
    if (locale === 'zh') await shot(page, 'phone-core-folded-zh');
    await canvas.getByRole('button', { name: startingWith(name) }).tap();
    const frame = canvas.getByRole('group', { name: t('core.contents', { name }) });
    await expect(frame.getByRole('button', { name: t('bundle.title') })).toBeVisible();
    await settleAnimations(page);
    return frame;
  }

  test('the expanded core keeps its built-in DLC cards in reach above the dock', async ({ page }) => {
    const frame = await openCore(page);
    await expectContained(frame, map(page));
    expectAbove(await bounds(frame), await bounds(dock(page)));
    expect(await covered(frame)).toBeNull();
    await expectNoPageOverflow(page);
    await shot(page, 'phone-core-builtins-en');
    if (shots) {
      const localized = await openCore(page, 'zh');
      await shot(page, 'phone-core-builtins-zh');
      await localized.getByRole('button', { name: catalog(configurationWorkbenchMessages, 'zh')('entryGroup.kindPlural') }).tap();
      await shot(page, 'phone-core-groups-zh');
      await localized.getByRole('button', { name: /^玄天界/u }).tap();
      await shot(page, 'phone-core-group-members-zh');
    }
  });

  async function openDlcSearch(page: Page, locale: Locale = 'zh', width = 320) {
    await page.setViewportSize({ width, height: 667 });
    const frame = await openCore(page, locale);
    const t = catalog(configurationWorkbenchMessages, locale);
    const name = '聚宝乾坤';
    await frame.getByRole('button', { name: startingWith(name) }).tap();
    const sheet = sheetFor(page, name);
    const field = sheet.getByRole('group', { name: t('bundle.search') });
    const search = field.getByRole('searchbox', { name: t('bundle.search') });
    const clear = field.getByRole('button', { name: t('bundle.clearSearch') });
    await expect(search).toBeVisible();
    await settleAnimations(page);
    return { sheet, t, name, field, search, clear };
  }

  test('a narrow DLC sheet keeps search beside the switch and clears it before closing', async ({ page }) => {
    const { sheet, t, name, field, search, clear } = await openDlcSearch(page);
    const install = sheet.getByRole('switch', { name: t('bundle.install', { name }) });
    expectAligned(await bounds(install), await bounds(search), 'centerY');
    expectAligned(await bounds(install), await bounds(sheet.getByText(t('entryGroup.enabled', { enabled: 5, total: 8 }))), 'centerY');
    await search.fill('万');
    await expect(sheet.getByRole('listitem')).toHaveCount(3);
    await expect(sheet.getByText(t('bundle.matches', { count: 3, total: 8 }))).toBeVisible();
    await expectContained(clear, field);
    await expectNoOverflow(field);
    await search.press('Escape');
    await expect(search).toHaveValue('');
    await expect(sheet.getByRole('listitem')).toHaveCount(8);
    await expectNoPageOverflow(page);
  });

  for (const [locale, width, fontSize] of [['zh', 320, '125%'], ['en', 354, '100%']] as const) {
    test(`DLC search fits the entry name and clear button at ${width}px with ${fontSize} text in ${locale}`, async ({ page }) => {
      const { sheet, field, search, clear } = await openDlcSearch(page, locale, width);
      await page.evaluate(size => { document.documentElement.style.fontSize = size; }, fontSize);
      await search.fill('势力详情_万宝楼');
      await expect(sheet.getByRole('listitem')).toHaveCount(1);
      await settleAnimations(page);
      await expectNoOverflow(search);
      await expectNoOverflow(field);
      await expectContained(clear, field);
      await expectContained(field, sheet);
      await clear.tap();
      await expect(search).toBeFocused();
      await expect(sheet.getByRole('listitem')).toHaveCount(8);
    });
  }

  test('DLC search stays fully visible on scroll and rotation and reveals the first match', async ({ page }) => {
    const { sheet, field, search, clear } = await openDlcSearch(page);
    const actions = dock(page, 'zh');
    const rows = sheet.getByRole('listitem');
    const expectFieldVisible = async () => {
      await settleAnimations(page);
      await expect(field).toBeInViewport({ ratio: 1 });
      expectAbove(await bounds(field), await bounds(actions));
      await expectNoOverflow(field);
      // A viewport intersection alone misses a sticky header or floating control painted over an edge.
      expect(await field.evaluate(element => {
        const { left, top, right, bottom, width, height } = element.getBoundingClientRect();
        const x = left + width / 2;
        const y = top + height / 2;
        const visible = (px: number, py: number) => element.contains(document.elementFromPoint(px, py));
        return visible(x, top + 1) && visible(x, bottom - 1) && visible(left + 1, y) && visible(right - 1, y);
      })).toBe(true);
    };
    await rows.last().scrollIntoViewIfNeeded();
    await expectFieldVisible();
    await search.fill('万');
    await expect(rows).toHaveCount(3);
    await expect(search).toBeFocused();
    expectAbove(await bounds(field), await bounds(rows.first()));
    expectAbove(await bounds(rows.first()), await bounds(actions));
    await page.setViewportSize({ width: 568, height: 320 });
    await expectFieldVisible();
    await expectDisjoint(rows.first(), actions);
    await page.evaluate(() => { document.documentElement.style.fontSize = '125%'; });
    await expectFieldVisible();
    await expectDisjoint(rows.first(), actions);
    await page.setViewportSize({ width: 480, height: 320 });
    await search.fill('势力详情_万宝楼');
    await expect(rows).toHaveCount(1);
    await expectFieldVisible();
    await expectNoOverflow(search);
    await expectContained(clear, field);
    expectAbove(await bounds(field), await bounds(rows.first()));
    await expectDisjoint(rows.first(), actions);
    await page.setViewportSize({ width: 320, height: 667 });
    await expectFieldVisible();
    expectAbove(await bounds(field), await bounds(rows.first()));
    expectAbove(await bounds(rows.first()), await bounds(actions));
  });

  for (const [width, fontSize] of [[512, '125%'], [568, '150%']] as const) {
    test(`DLC clear and entry switches receive taps at ${width}px with ${fontSize} text`, async ({ page }) => {
      const { sheet, field, search, clear } = await openDlcSearch(page);
      const actions = dock(page, 'zh');
      const rows = sheet.getByRole('listitem');
      await page.setViewportSize({ width, height: 320 });
      await page.evaluate(size => { document.documentElement.style.fontSize = size; }, fontSize);
      await settleAnimations(page);
      await search.fill('万');
      await expect(rows).toHaveCount(3);
      await settleAnimations(page);
      await expect(field).toBeInViewport({ ratio: 1 });
      await expectDisjoint(field, actions);
      expect(await covered(clear)).toBeNull();
      await clear.tap();
      await expect(search).toHaveValue('');
      await search.fill('万');
      await expect(rows).toHaveCount(3);
      const entry = rows.first().getByRole('switch');
      await entry.scrollIntoViewIfNeeded();
      await expect(entry).toBeInViewport({ ratio: 1 });
      await expectDisjoint(entry, actions);
      expect(await covered(entry)).toBeNull();
      await entry.tap();
    });
  }

  for (const [title, installed] of [['聚宝乾坤', true], ['桃花灼灼', false]] as const) {
    test(`closing the ${title} built-in DLC sheet returns to the expanded core`, async ({ page }) => {
      if (!installed) await page.setViewportSize({ width: 375, height: 667 });
      const frame = await openCore(page);
      const card = frame.getByRole('button', { name: new RegExp(title, 'u') });
      await card.tap();
      const sheet = sheetFor(page, title);
      await expect(sheet.getByRole('switch', { name: workbench('bundle.install', { name: title }) }))
        .toBeChecked({ checked: installed });
      await settleAnimations(page);
      const visibleFrame = map(page, true).getByRole('group', { name: workbench('core.contents', { name: graph('node.core') }), includeHidden: true });
      expectAbove(await bounds(visibleFrame), await bounds(sheet));
      await shot(page, `phone-core-dlc-${installed ? 'installed' : 'available'}`);
      // A sibling remains tappable while the sheet is open.
      const sibling = installed ? '桃花灼灼' : '聚宝乾坤';
      await visibleFrame.getByRole('button', { name: new RegExp(sibling, 'u'), includeHidden: true }).tap();
      await expect(sheetFor(page, sibling)).toBeVisible();
      await visibleFrame.getByRole('button', { name: new RegExp(title, 'u'), includeHidden: true }).tap();
      await sheet.getByRole('button', { name: workbench('phone.closeSheet', { title }) }).tap();
      await expect(sheet).toBeHidden();
      await settleAnimations(page);
      await expect(card).toBeInViewport({ ratio: 1 });
      expect(await covered(card)).toBeNull();
    });
  }

  test('paging through the expanded core opens just the chosen entry group in its sheet', async ({ page }) => {
    const frame = await openCore(page);
    await frame.getByRole('button', { name: workbench('entryGroup.kindPlural') }).tap();
    await expect(frame.getByRole('button', { name: /基础世界书/u })).toBeVisible();
    await shot(page, 'phone-core-groups');
    const next = frame.getByRole('button', { name: workbench('inspector.nextPage') });
    const title = '道渊小手机';
    const last = frame.getByRole('button', { name: new RegExp(title, 'u') });
    await expect(last).toBeHidden();
    do {
      await next.tap();
      await settleAnimations(page);
    } while (!await last.isVisible() && await next.isEnabled());
    await last.tap();
    const sheet = sheetFor(page, title);
    await expect(sheet.getByRole('switch', { name: graph('value_toggle', { value1: '道渊小手机·总控' }) })).toBeVisible();
    await expect(sheet.getByText('基础世界书·总控')).toHaveCount(0);
    await shot(page, 'phone-core-group-members');
  });

  test('a narrow item sheet keeps its actions on one line and returns from pinning in More', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 667 });
    await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=file`);
    await node(page, qingyun).tap();
    const sheet = sheetFor(page, qingyun);
    const toggle = sheet.getByRole('switch', { name: graph('value_toggle', { value1: qingyun }) });
    const uninstall = sheet.getByRole('button', { name: graph('remove_value', { value1: qingyun }) });
    const more = sheet.getByRole('button', { name: workbench('inspector.actions') });
    const pin = page.getByRole('button', { name: graph('pin_vvalue', { value1: '1.0.0' }) });
    await expect(toggle).toHaveText(graph('partly_enabled'));
    await page.evaluate(() => { document.documentElement.style.fontSize = '150%'; });
    await settleAnimations(page);
    await expectNoOverflow(toggle);
    await expectContained(more, await viewport(page));
    expectAligned(await bounds(toggle), await bounds(uninstall), 'centerY');
    expectAligned(await bounds(uninstall), await bounds(more), 'centerY');
    await expect(pin).toHaveCount(0);
    await more.tap();
    await pin.tap();
    await expect(sheet.getByText(graph('vvalue_pinned', { value1: '1.0.0' }))).toBeVisible();
    await expect(more).toBeFocused();
  });

  test('an item rises at half height, pulls up to its entries, and leaves the map controls clear', async ({ page }) => {
    await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=file`);
    await node(page, qingyun).click();
    // The sheet is named by its title, the selection.
    const sheet = sheetFor(page, qingyun);
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('heading', { name: qingyun })).toBeVisible();
    await settleAnimations(page);
    await shot(page, 'phone-item-half');
    // The focus chip names the selection and starts inside the map, not scrolled past its edge; the half
    // sheet rises below it.
    const chip = page.locator('[class*="focusChip"]');
    await expect(chip).toContainText(`${qingyun} · `);
    const chipBox = await bounds(chip);
    await expectContained(chipBox, await viewport(page));
    expect(await page.locator('[class*="canvas"]').first().evaluate((element) => element.scrollLeft)).toBe(0);
    const halfBox = await bounds(sheet);
    expectAbove(chipBox, halfBox);
    // Fit view leaves the float slot while a sheet is open.
    await expect(page.getByRole('button', { name: workbench('map.fit') })).toHaveCount(0);
    // The dock and tab bar remain usable above the sheet.
    expect(await covered(dock(page).getByRole('button', { includeHidden: true }).first())).toBeNull();
    expect(await covered(tabBar(page).getByRole('link', { includeHidden: true }).first())).toBeNull();
    // The map still selects under the half sheet: another item takes the sheet.
    await node(page, bestiary, true).click();
    await expect(sheetFor(page, bestiary)).toBeVisible();
    await node(page, qingyun, true).click();
    await expectFlatAndStill(page);
    await sheet.getByRole('button', { name: workbench('phone.raise') }).click();
    await expect.poll(async () => (await bounds(sheet)).height).toBeGreaterThan(halfBox.height);
    await expectContained(sheet, await viewport(page));
    await shot(page, 'phone-item-full');
    await sheet.getByRole('button', { name: workbench('phone.closeSheet', { title: qingyun }) }).click();
    await expect(sheet).toBeHidden();
  });

  test('entries scroll behind the Tavern dock and the last controls clear it', async ({ page }) => {
    await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=tavern&step=loaded`);
    await node(page, qingyun).click();
    const sheet = sheetFor(page, qingyun);
    await sheet.getByRole('tab', { name: startingWith(workbench('search.scope.entry')) }).click();
    await settleAnimations(page);
    const actions = await bounds(dock(page));
    const entries = sheet.getByRole('list', { name: startingWith(workbench('search.scope.entry')) });
    expect(await entries.evaluate((list, { x, y, width, height }) => (
      document.elementsFromPoint(x + width / 2, y + height / 2).includes(list)
    ), actions)).toBe(true);
    await shot(page, 'phone-dock-entries');
    const next = sheet.getByRole('button', { name: workbench('inspector.nextPage') });
    await next.evaluate(button => button.scrollIntoView({ block: 'end' }));
    expectAbove(await bounds(next), actions);
    await next.click();
    await expect(next).toBeDisabled();
  });

  test('a text-patched Core entry opens its line diff inside the item sheet', async ({ page }) => {
    await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=file&textpatch=1`);
    // The core sits past the phone map's first view; a tap selects it all the same.
    await node(page, '道源核心').dispatchEvent('click');
    const sheet = sheetFor(page, '道源核心');
    await sheet.getByRole('button', { name: workbench('phone.raise') }).click();
    await sheet.getByRole('tab', { name: startingWith(workbench('search.scope.entry')) }).click();
    const row = sheet.getByRole('listitem').filter({ hasText: '世界观总纲' });
    await expect(row).toContainText(workbench('replacement.state.merged'));
    await row.getByRole('button', { name: workbench('replacement.showChanges') }).click();
    const diff = sheet.getByRole('group', { name: 'Line changes' });
    await expect(diff).toContainText('寒山以北为雪境');
    await expectContainedHorizontally(diff, await bounds(sheet));
    for (const theme of ['dark', 'light']) {
      await setTheme(page, theme);
      await shot(page, `phone-textpatch-${theme}`);
    }
  });

  for (const [length, name] of focusNames) {
    test(`a ${length} package name keeps Overview on the map above the item sheet`, async ({ page }) => {
      await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=file&qingyun=${encodeURIComponent(name)}`);
      await node(page, name).click();
      await expect(sheetFor(page, name)).toBeVisible();
      await settleAnimations(page);
      await expectOverviewInReach(page, name, workbench('map.overview'));
    });
  }

  test('directory repairs fit in phone Checks and a title opens the exact entry', async ({ page }) => {
    const t = catalog(configurationWorkbenchMessages, 'zh');
    const name = '玄天界关键人物';
    await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=tavern&step=loaded&zh=1&findings=1&textpatch=1`);
    await expect(page.getByRole('button', { name: t('checks.disableNamed', { name }) })).toHaveCount(0);
    await page.getByRole('button', { name: startingWith(t('phone.status.open', { state: slot })) }).click();
    const sheet = page.getByRole('dialog', { name: t('phone.sheet.checks') });
    await expect(sheet.getByRole('button', { name: t('checks.undo') })).toBeEnabled();
    for (const key of ['checks.restoreNamed', 'checks.disableNamed'] as const) {
      const action = sheet.getByRole('button', { name: t(key, { name }) });
      await action.scrollIntoViewIfNeeded();
      await expect(action).toBeInViewport({ ratio: 1 });
      await expectContainedHorizontally(await bounds(action), await bounds(sheet));
    }
    await shot(page, 'phone-directory-checks');
    const directory = sheet.getByRole('article').filter({ has: page.getByRole('button', { name: t('checks.disableNamed', { name }) }) });
    await directory.getByRole('button', { name, exact: true }).click();
    const row = page.getByRole('dialog').getByRole('listitem').filter({ hasText: name });
    await expect(row).toBeFocused();
    await expect(row).toBeInViewport();
    await expectNoPageOverflow(page);
  });

  test('Checks and Adjustments open from the status line with their actions in the header', async ({ page }) => {
    await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=tavern&step=loaded`);
    await page.getByRole('button', { name: openChecks }).click();
    const sheet = page.getByRole('dialog', { name: workbench('phone.sheet.checks') });
    await expect(sheet).toBeVisible();
    // Both tabs allow one undo. Only Adjustments offers Reset all.
    const autoResolve = sheet.getByRole('button', { name: preview('resolve_automatically') });
    const undo = sheet.getByRole('button', { name: startingWith(preview('undo_adjustment')) });
    const resetAll = sheet.getByRole('button', { name: startingWith(preview('reset_all_adjustments')) });
    await expect(autoResolve).toBeVisible();
    await expect(sheet.getByRole('button', { name: workbench('checks.undo') })).toBeEnabled();
    await expect(resetAll).toHaveCount(0);
    await expect(sheet.getByText(graph('character_scripts_are_turned_off'))).toBeVisible();
    await expectFlatAndStill(page);
    await shot(page, 'phone-checks');
    await sheet.getByRole('tab', { name: adjustmentsTab }).click();
    await expect(undo).toBeVisible();
    await expect(sheet.getByRole('button', { name: workbench('checks.undo') })).toHaveCount(0);
    await expect(resetAll).toBeVisible();
    await expect(autoResolve).toHaveCount(0);
    await shot(page, 'phone-adjustments');
  });

  test('Browse opens category tiles, a tile its windowed list, and Search its own sheet', async ({ page }) => {
    await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=file`);
    await page.getByRole('button', { name: browseName }).click();
    const browse = sheetFor(page, browseName);
    const modTile = browse.getByRole('button', { name: startingWith(`${modCategory}, `) });
    await expect(modTile).toBeVisible();
    await shot(page, 'phone-browse');
    await modTile.click();
    await expect(browse.getByRole('region', { name: modCategory })).toBeVisible();
    await expect(browse.getByRole('list', { name: modCategory })).toBeVisible();
    await shot(page, 'phone-category');
    await browse.getByRole('button', { name: browseName }).click();
    await expect(modTile).toBeVisible();
    await browse.getByRole('button', { name: workbench('phone.closeSheet', { title: browseName }) }).click();
    await expect(browse).toBeHidden();

    // Search takes the top bar: the shell's field and Cancel, with the results filling the page under it.
    await page.getByRole('button', { name: phoneSearch }).click();
    await expect(page.getByRole('banner').getByRole('searchbox', { name: searchName })).toBeFocused();
    await page.keyboard.type(query);
    const search = page.getByRole('listbox', { name: workbench('search.results') });
    await expect(search.getByRole('option').first()).toBeVisible();
    await expectFlatAndStill(page);
    await shot(page, 'phone-search');
    await search.getByRole('option', { name: new RegExp(escape(qingyun), 'u') }).first().click();
    await expect(sheetFor(page, qingyun)).toBeVisible();
  });

  test('the ⋯ menu adds Undo, Reset all and Legend before the shell’s own rows', async ({ page }) => {
    await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=tavern&step=confirm`);
    // The ⋯ trigger names its unread notifications, as its badge shows them.
    await page.getByRole('button', { name: moreMenu }).click();
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem', { name: new RegExp(escape(tavern('read_again')), 'u') })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: startingWith(workbench('phone.menu.undo')) })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: startingWith(workbench('phone.menu.reset')) })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: new RegExp(escape(workbench('map.legend')), 'u') })).toBeVisible();
    // The shell's rows: the fixture's Notifications row with its count, and Light mode saying Off instead of
    // drawing a switch.
    await expect(menu.getByRole('menuitem', { name: 'Notifications' })).toContainText(`${unread} unread`);
    await expect(menu.getByRole('menuitemcheckbox', { name: ui('lightMode') })).toContainText(ui('toggleOff'));
    await shot(page, 'phone-tavern-menu');
  });

  for (const step of ['read', 'loaded', 'confirm', 'saving', 'failed'] as const) {
    test(`Tavern ${step}: the dock holds the task and the toast spans the width above it`, async ({ page }) => {
      await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=tavern&step=${step}`);
      if (step === 'read') {
        await expect(dock(page).getByRole('button', { name: tavern('read_current_character') })).toBeVisible();
      }
      if (step === 'loaded') {
        await expect(dock(page).getByRole('button', { name: tavern('read_again') })).toBeVisible();
        await expect(dock(page).getByRole('button', { name: tavern('apply_to_sillytavern') })).toBeVisible();
      }
      if (step === 'confirm') {
        // While a save waits, Read again moves into ⋯.
        await expect(dock(page).getByRole('button', { name: tavern('read_again') })).toHaveCount(0);
        await expect(dock(page).getByRole('button', { name: tavern('confirm_apply_to_sillytavern') })).toBeVisible();
      }
      if (step === 'confirm' || step === 'saving' || step === 'failed') {
        const toast = toasts(page).getByRole('dialog', { includeHidden: true })
          .or(toasts(page).getByRole('alertdialog', { includeHidden: true })).first();
        await expect(toast).toBeVisible();
        await settleAnimations(page);
        const [toastBox, dockBox, frame] = await Promise.all([bounds(toast), bounds(dock(page)), viewport(page)]);
        expectAbove(toastBox, dockBox);
        // Spanning the width: the toast is centred with one inset on each side, as wide as the dock or wider.
        expectAligned(toastBox, frame, 'centerX');
        expect(toastBox.width).toBeGreaterThanOrEqual(dockBox.width - 1);
      }
      await expectFlatAndStill(page);
      await shot(page, `phone-tavern-${step}`);
    });
  }

  for (const [locale, fontSize] of [['en', '100%'], ['en', '125%'], ['zh', '125%']] as const) {
    test(`at 320px with ${fontSize} text in ${locale} the save, its failure and an expired session stay readable`, async ({ page }) => {
      const t = { tavern: catalog(tavernSnapshotMessages, locale), preview: catalog(localPreviewMessages, locale), ui: catalog(uiMessages, locale) };
      await page.setViewportSize({ width: 320, height: 640 });
      const open = async (state: string) => {
        await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=tavern${locale === 'zh' ? '&zh=1' : ''}&${state}`);
        await page.evaluate((size) => { document.documentElement.style.fontSize = size; }, fontSize);
        await settleAnimations(page);
      };

      await open('step=confirm');
      for (const width of [360, 320]) {
        await page.setViewportSize({ width, height: 640 });
        for (const key of ['cancel', 'confirm_apply_to_sillytavern'] as const) {
          const label = dock(page, locale).getByText(t.tavern(key), { exact: true });
          await expectNoOverflow(label);
          expect(await covered(label)).toBeNull();
        }
      }

      // The failure is announced over the page; inside the sheet that covers it, its report stays in reach.
      await open('step=failed');
      await page.getByRole('button', { name: startingWith(catalog(configurationWorkbenchMessages, locale)('phone.status.open', { state: slot })) }).click();
      const report = page.getByRole('dialog', { name: catalog(configurationWorkbenchMessages, locale)('phone.sheet.checks') })
        .getByRole('button', { name: t.tavern('copy_failure_details') });
      await expect(report).toBeVisible();
      await settleAnimations(page);
      await expect(report).toBeInViewport({ ratio: 1 });
      expect(await covered(report)).toBeNull();
      await expectNoPageOverflow(page);

      await open('step=loaded&session=expired');
      const source = page.getByRole('status').filter({ hasText: t.preview('tavern.reopenPrevious') });
      await expect(source).toBeInViewport({ ratio: 1 });
      await expectNoOverflow(source);
      expect(await covered(source)).toBeNull();
      await shot(page, `phone-320-expired-${locale}`);
    });
  }

  test('before a card is read the dock holds Select JSON file', async ({ page }) => {
    await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=empty`);
    await expect(dock(page).getByRole('button', { name: workspace('select_json_file') })).toBeVisible();
    await expect(page.getByRole('banner').getByRole('status')).toContainText(workspace('no_file_selected'));
    await expectFlatAndStill(page);
    await shot(page, 'phone-empty');
  });

  // A phone on its side keeps the phone page, with little room left between the top bar and the dock.
  test.describe('on its side', () => {
    test.use({ viewport: { width: 568, height: 320 } });

    /** Scrolled to, the target shows whole, above the dock, with nothing drawn over it. */
    async function expectInReach(page: Page, target: Locator) {
      await target.scrollIntoViewIfNeeded();
      await expect(target).toBeInViewport({ ratio: 1 });
      expectAbove(await bounds(target), await bounds(dock(page)));
      expect(await covered(target)).toBeNull();
    }

    test('the legend ends above the dock and scrolls to its last line', async ({ page }) => {
      await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=file`);
      await page.getByRole('button', { name: moreMenu }).click();
      await page.getByRole('menuitem', { name: new RegExp(escape(workbench('map.legend')), 'u') }).click();
      const legend = page.getByRole('dialog', { name: workbench('map.legend') });
      await expect(legend).toBeVisible();
      expectAbove(await bounds(legend), await bounds(dock(page)));
      await expectInReach(page, legend.getByRole('listitem').last());
    });

    test('Checks scrolls past its tabs and actions to the last check', async ({ page }) => {
      await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=tavern&step=loaded`);
      await page.getByRole('button', { name: openChecks }).click();
      const sheet = page.getByRole('dialog', { name: workbench('phone.sheet.checks') });
      await expect(sheet).toBeVisible();
      await expectInReach(page, sheet.getByRole('heading', { name: graph('character_scripts_are_turned_off') }));
    });

    test('an item’s half sheet scrolls to its last relation', async ({ page }) => {
      await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=file`);
      await page.getByRole('button', { name: phoneSearch }).click();
      await expect(page.getByRole('searchbox', { name: searchName })).toBeFocused();
      await page.keyboard.type(query);
      await page.getByRole('listbox', { name: workbench('search.results') })
        .getByRole('option', { name: new RegExp(escape(qingyun), 'u') }).first().click();
      const sheet = sheetFor(page, qingyun);
      await expect(sheet.getByRole('switch').first()).toBeAttached();
      await expectInReach(page, sheet.getByRole('definition').last().getByRole('button').last());
    });

    test('a category opened from a scrolled Browse starts at its way back', async ({ page }) => {
      await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=file`);
      await page.getByRole('button', { name: browseName }).click();
      const browse = sheetFor(page, browseName);
      const tile = browse.getByRole('button', { name: startingWith(`${modCategory}, `) });
      await tile.hover();
      await page.mouse.wheel(0, 200);
      await tile.click();
      await expect(browse.getByRole('list', { name: modCategory })).toBeAttached();
      await expect(browse.getByRole('button', { name: browseName })).toBeInViewport({ ratio: 1 });
    });

    test('a category keeps room for its list under the filters', async ({ page }) => {
      await page.goto(`${fixture.origin}/?page=1&layout=phone&mode=file`);
      await page.getByRole('button', { name: browseName }).click();
      const browse = sheetFor(page, browseName);
      await browse.getByRole('button', { name: startingWith(`${modCategory}, `) }).click();
      await expectInReach(page, browse.getByRole('list', { name: modCategory }).getByRole('listitem').first());
    });
  });
});
