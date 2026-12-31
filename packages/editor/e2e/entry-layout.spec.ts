import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { expectNoOverflow } from '@daoyuan/config/testing/browser-geometry';

import { messages } from '../src/authoring/ui/editor/entries/messages';
import { startEntryLayoutFixture } from './fixtures/entry-layout/server';
import type { StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';
import {
  LONG_REGEX_SCRIPT_NAME as regexFixtureScriptName,
  LONG_REGEX_EXPRESSION as regexFixtureExpression,
} from './fixtures/entry-layout/read-models';

let fixture: StaticReactSpa;
test.use({ isMobile: false, hasTouch: false, viewport: { width: 1600, height: 900 } });
test.beforeAll(async () => {
  fixture = await startEntryLayoutFixture();
});
test.afterAll(async () => { await fixture?.close(); });

async function openRegexFixture(context: BrowserContext) {
  const regexFixture = await startEntryLayoutFixture('long-regex');
  const page = await context.newPage();
  await page.goto(`${regexFixture.origin}/workshop/drafts/layout/entries`);
  await expect(page.getByRole('heading', { name: 'Entries', exact: true })).toBeVisible();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue(regexFixtureScriptName);
  await page.evaluate(() => document.fonts.ready);
  return { page, close: regexFixture.close, origin: regexFixture.origin };
}

/** Bounds of a control and its entry panel, to check the control stays inside the panel. */
async function panelContainment(control: Locator) {
  return control.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const panel = element.closest('article')!.getBoundingClientRect();
    return {
      control: { left: rect.left, right: rect.right },
      panel: { left: panel.left, right: panel.right },
      viewportRight: innerWidth,
    };
  });
}

async function openWorkspace(page: Page, listOnly = false) {
  await page.goto(`${fixture.origin}/workshop/drafts/layout/entries${listOnly ? '?list' : ''}`);
  await expect(page.getByRole('heading', { name: 'Entries', exact: true })).toBeVisible();
  if (!listOnly) await expect(page.getByLabel("Name", { exact: true })).toHaveValue('条目 1');
  await page.evaluate(() => document.fonts.ready);
}

/**
 * The tablet toolbar either pins to the top once the global header scrolls away, above where the header's
 * label sits at rest, or rides below the shown header.
 */
async function toolbarStates(page: Page, section: Locator, header: Locator) {
  const rest = await page.evaluate(() => window.scrollY);
  await page.evaluate(() => window.scrollTo(0, 0));
  const headerBox = await header.boundingBox();
  if (!headerBox) throw new Error('The global header is not rendered');
  const restLine = headerBox.y + headerBox.height;
  await page.evaluate((top) => window.scrollTo(0, top), rest);
  return {
    pinned: () => expect.poll(async () => (await section.boundingBox())?.y).toBeLessThan(restLine),
    belowHeader: () => expect.poll(async () => {
      const [sectionBox, shownHeader] = await Promise.all([section.boundingBox(), header.boundingBox()]);
      return Boolean(sectionBox && shownHeader && shownHeader.y >= 0 && sectionBox.y >= shownHeader.y + shownHeader.height);
    }).toBe(true),
  };
}

test.describe('tablet editor toolbar', () => {
  test('tablet editor toolbar follows the global header on scroll and resize', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 700 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${fixture.origin}/workshop/drafts/layout/entries?topbar`);
    const section = page.getByRole('combobox', { name: 'Switch section' });
    const header = page.getByText('Workshop', { exact: true });
    await expect(section).toBeVisible();
    const { pinned, belowHeader } = await toolbarStates(page, section, header);
    await page.evaluate(() => window.scrollTo(0, 500));
    await expect.poll(async () => (await header.boundingBox())?.y).toBeLessThan(0);
    await pinned();
    await expect(page.getByRole('button', { name: 'No issues' })).toBeVisible();
    await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible();

    await page.evaluate(() => window.scrollBy(0, -100));
    await expect.poll(async () => (await header.boundingBox())?.y).toBeGreaterThanOrEqual(0);
    await belowHeader();

    await page.evaluate(() => window.scrollBy(0, 100));
    await pinned();
    await page.setViewportSize({ width: 1024, height: 700 });
    await expect(section).toBeHidden();
    await page.setViewportSize({ width: 800, height: 700 });
    await expect(section).toBeVisible();
    await belowHeader();
    await page.setViewportSize({ width: 640, height: 700 });
    await expect(section).toBeHidden();
    await page.setViewportSize({ width: 641, height: 700 });
    await expect(section).toBeVisible();
    await belowHeader();
  });

  test('tablet header and editor toolbar move without overlapping', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 700 });
    await page.goto(`${fixture.origin}/workshop/drafts/layout/entries?topbar`);
    const header = page.getByText('Workshop', { exact: true });
    const section = page.getByRole('combobox', { name: 'Switch section' });
    await expect(section).toBeVisible();
    const { pinned, belowHeader } = await toolbarStates(page, section, header);
    await page.evaluate(() => window.scrollTo(0, 500));
    await pinned();
    await page.evaluate(() => window.scrollBy(0, -100));
    await belowHeader();

    for (const delta of [100, -100]) {
      const gaps = await page.evaluate(async ({ delta }) => {
        const header = document.querySelector('.c-topbar')!;
        const toolbar = document.querySelector('.c-ed-topbar')!;
        window.scrollBy(0, delta);
        const samples: number[] = [];
        const start = performance.now();
        while (performance.now() - start < 450) {
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          samples.push(toolbar.getBoundingClientRect().top - header.getBoundingClientRect().bottom);
        }
        return samples;
      }, { delta });
      expect(gaps.length).toBeGreaterThan(0);
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(0);
      if (delta > 0) {
        await pinned();
      } else {
        await belowHeader();
      }
    }
  });
});

test.describe('script resource entries', () => {
  let scriptFixture: StaticReactSpa;
  test.beforeAll(async () => { scriptFixture = await startEntryLayoutFixture('script'); });
  test.afterAll(async () => { await scriptFixture.close(); });
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${scriptFixture.origin}/workshop/drafts/layout/entries`);
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('互动面板');
  });

  test('metadata and replacement controls stay inside the entry panel', async ({ page }) => {
    const controls = [
      page.getByRole('textbox', { name: 'Name', exact: true }),
      page.getByRole('switch', { name: 'Enabled by default', exact: true }),
      page.getByRole('button', { name: 'Choose file', exact: true }),
    ];
    for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport);
      for (const control of controls) {
        await expect(control).toBeVisible();
        const layout = await panelContainment(control);
        expect(layout.control.left).toBeGreaterThanOrEqual(layout.panel.left - 1);
        expect(layout.control.right).toBeLessThanOrEqual(layout.panel.right + 1);
        expect(layout.panel.right).toBeLessThanOrEqual(layout.viewportRight + 1);
      }
      await page.screenshot({ path: test.info().outputPath(`script-resource-${viewport.width}.png`) });
    }
  });

  test('the New entry popover keeps its controls inside the viewport on desktop and mobile', async ({ page }) => {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 320, height: 700 }]) {
      await page.setViewportSize(viewport);
      if (viewport.width < 640) await page.getByRole('button', { name: 'Entries', exact: true }).click();
      await page.getByRole('button', { name: 'New', exact: true }).click();
      const popover = page.getByRole('dialog', { name: 'New entry', exact: true });
      await popover.getByRole('button', { name: 'Character', exact: true }).click();
      const [nameBox, createBox, popoverBox] = await Promise.all([
        popover.getByRole('textbox', { name: /^Name/u }).boundingBox(),
        popover.getByRole('button', { name: 'Create character entry', exact: true }).boundingBox(),
        popover.boundingBox(),
      ]);
      for (const box of [nameBox!, createBox!]) {
        expect(box.x).toBeGreaterThanOrEqual(popoverBox!.x);
        expect(box.x + box.width).toBeLessThanOrEqual(popoverBox!.x + popoverBox!.width);
      }
      expect(popoverBox!.x).toBeGreaterThanOrEqual(0);
      expect(popoverBox!.x + popoverBox!.width).toBeLessThanOrEqual(viewport.width);
      await page.keyboard.press('Escape');
      await expect(popover).toBeHidden();
    }
  });
});

function entryButton(page: Page, number: number) {
  return page.getByRole('region', { name: "Worldbook and character order", exact: true })
    .getByRole('button', { name: `条目 ${number}`, exact: true });
}

async function scrollEntryListToEnd(page: Page) {
  const last = entryButton(page, 36);
  // Viewport changes can resize the pane after the initial layout frame. Reach
  // its final scroll end, rather than the end of its previous height.
  await waitForStableEntryGeometry(last);
  const hasIndependentScroller = await last.evaluate((button) => {
    for (let ancestor = button.parentElement; ancestor; ancestor = ancestor.parentElement) {
      if (/auto|scroll/u.test(getComputedStyle(ancestor).overflowY)
        && ancestor.scrollHeight > ancestor.clientHeight) {
        ancestor.scrollTop = ancestor.scrollHeight;
        return true;
      }
    }
    return false;
  });
  expect(hasIndependentScroller, 'desktop entries should scroll independently of the long detail').toBe(true);
  await waitForStableEntryGeometry(last);
  return last;
}

async function expectFullyReachable(button: Locator) {
  await expect.poll(() => button.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const viewport = { top: 0, bottom: innerHeight, left: 0, right: innerWidth };
    const clips = [viewport];
    for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
      if (/auto|scroll|hidden|clip/u.test(getComputedStyle(ancestor).overflowY)) {
        clips.push(ancestor.getBoundingClientRect());
      }
    }
    const contained = clips.every((clip) => rect.top >= clip.top && rect.bottom <= clip.bottom
      && rect.left >= clip.left && rect.right <= clip.right);
    const target = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return contained && ((element instanceof HTMLButtonElement && element.disabled)
      || target === element || element.contains(target));
  }), 'the final entry must be fully visible and clickable without moving the outer page').toBe(true);
}

async function waitForStableEntryGeometry(button: Locator) {
  await button.evaluate((element) => new Promise<void>((resolve, reject) => {
    let previous = '';
    let unchangedSince = performance.now();
    const started = performance.now();
    const sample = () => {
      const rectangles = [];
      for (let ancestor: HTMLElement | null = element as HTMLElement; ancestor; ancestor = ancestor.parentElement) {
        const rect = ancestor.getBoundingClientRect();
        rectangles.push([rect.x, rect.y, rect.width, rect.height, ancestor.scrollTop, ancestor.scrollHeight]);
      }
      const signature = JSON.stringify([scrollX, scrollY, innerWidth, innerHeight, rectangles]);
      if (signature !== previous) {
        previous = signature;
        unchangedSince = performance.now();
      } else if (performance.now() - unchangedSince >= 160) {
        resolve();
        return;
      }
      if (performance.now() - started >= 2_000) {
        reject(new Error('Entry geometry did not settle after viewport or document scroll changed'));
        return;
      }
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }));
}

async function inspectFinalEntryGeometry(page: Page) {
  const last = entryButton(page, 36);
  const detail = await last.evaluate((element) => {
    const rect = (target: Element) => {
      const value = target.getBoundingClientRect();
      return { top: value.top, bottom: value.bottom, left: value.left, right: value.right, width: value.width, height: value.height };
    };
    const clips = [{ top: 0, bottom: innerHeight, left: 0, right: innerWidth }];
    let pane: null | { rect: ReturnType<typeof rect>; clientHeight: number; scrollHeight: number; scrollTop: number } = null;
    for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
      if (/auto|scroll|hidden|clip/u.test(getComputedStyle(ancestor).overflowY)) clips.push(rect(ancestor));
      if (!pane && /auto|scroll/u.test(getComputedStyle(ancestor).overflowY)) {
        pane = { rect: rect(ancestor), clientHeight: ancestor.clientHeight, scrollHeight: ancestor.scrollHeight, scrollTop: ancestor.scrollTop };
      }
    }
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const texts: Array<{ text: string; top: number; bottom: number; fullyVisible: boolean }> = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      if (!text) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const bound of range.getClientRects()) {
        texts.push({ text, top: bound.top, bottom: bound.bottom, fullyVisible: clips.every((clip) => bound.top >= clip.top && bound.bottom <= clip.bottom) });
      }
    }
    return { button: rect(element), pane, clips, texts, outerScrollY: scrollY, viewportHeight: innerHeight };
  });
  const row = await page.getByRole('listitem').filter({ has: page.getByRole('button', { name: '条目 36', exact: true }) }).boundingBox();
  const controls = await Promise.all(['Reorder 条目 36'].map(async (name) => ({
    name,
    bounds: await page.getByRole('button', { name, exact: true }).boundingBox(),
  })));
  const header = await page.getByRole('banner', { name: 'Workshop navigation', exact: true }).boundingBox();
  const title = await page.getByRole('heading', { name: 'Entries', exact: true }).boundingBox();
  return { ...detail, row, controls, header, title };
}

async function expectFinalEntryVisible(page: Page) {
  const last = entryButton(page, 36);
  await waitForStableEntryGeometry(last);
  await expectFullyReachable(last);
  // The grip shows while the row is hovered. Hover its type icon, which opens no name tooltip over the grip.
  await last.locator('xpath=..').hover({ position: { x: 12, y: 12 } });
  await expectFullyReachable(page.getByRole('button', { name: 'Reorder 条目 36', exact: true }));
  const geometry = await inspectFinalEntryGeometry(page);
  expect(geometry.texts.every((text) => text.fullyVisible), 'the final entry label and type must not be clipped').toBe(true);
  expect(geometry.row!.y + geometry.row!.height, 'the final row must retain visible space below it').toBeLessThan(geometry.pane!.rect.bottom);
  return geometry;
}

async function interceptEntryReads(page: Page) {
  let finishRead: (() => void) | null = null;
  await page.route('**/workshop/api/drafts/*/entries/*', async (route) => {
    // Delay the real fixture read, preserving its response and production decode.
    const response = await route.fetch();
    await new Promise<void>((resolve) => { finishRead = resolve; });
    await route.fulfill({ response });
  });
  return async () => {
    await expect.poll(() => finishRead !== null).toBe(true);
    finishRead!();
    finishRead = null;
  };
}

/** The list toolbar keeps New at its end, inside the entry list panel. */
async function expectToolbarInPanel(page: Page) {
  const panel = page.getByRole('complementary', { name: 'Entry list', exact: true });
  const action = page.getByRole('button', { name: 'New', exact: true });
  const [panelBox, actionBox] = await Promise.all([panel.boundingBox(), action.boundingBox()]);
  expect(actionBox!.x).toBeGreaterThan(panelBox!.x);
  expect(actionBox!.x + actionBox!.width).toBeLessThanOrEqual(panelBox!.x + panelBox!.width);
  expect(panelBox!.x + panelBox!.width - actionBox!.x - actionBox!.width).toBeLessThan(16);
}

for (const width of [390, 1280]) {
  test(`MVU routing choices fit the entry panel and are clickable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`${fixture.origin}/workshop/drafts/layout/entries`);
    const scope = page.getByRole('group', { name: messages.en['fields.mvuScope'] });
    const update = scope.getByRole('button', { name: messages.en['fields.mvuScope.update'] });
    await expect(scope).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await update.click();
    await expect(update).toHaveAttribute('aria-pressed', 'true');
    const { control, panel, viewportRight } = await panelContainment(scope);
    expect(control.left).toBeGreaterThanOrEqual(panel.left);
    expect(control.right).toBeLessThanOrEqual(Math.min(panel.right, viewportRight));
    await expectNoOverflow(scope);
  });
}

test('the list toolbar keeps New inside the panel and swaps to the selection bar', async ({ page }) => {
  await openWorkspace(page);
  await expectToolbarInPanel(page);
  await page.screenshot({ path: test.info().outputPath('desktop-toolbar.png') });
  await page.getByRole('button', { name: 'Select entries', exact: true }).click();
  await expect(page.getByRole('button', { name: 'New', exact: true })).toBeHidden();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expectToolbarInPanel(page);
});

test('the sticky title row leaves the entry editor beside it visible as the page scrolls', async ({ page }) => {
  await openWorkspace(page);
  const title = page.getByRole('heading', { name: 'Entries', exact: true });
  const editor = page.locator('article').filter({ has: page.getByLabel('Name', { exact: true }) });
  await page.evaluate(() => window.scrollTo(0, 400));
  await expect.poll(async () => (await editor.boundingBox())?.y ?? Infinity).toBeLessThan((await title.boundingBox())!.y);
  // The point beside the title, inside the editor column, shows the editor rather than the title row's mask.
  const covered = await editor.evaluate((element, y) => {
    const box = element.getBoundingClientRect();
    return !element.contains(document.elementFromPoint(box.left + box.width / 2, y));
  }, (await title.boundingBox())!.y + 1);
  expect(covered).toBe(false);
});

test('the list toolbar keeps New inside the panel on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWorkspace(page, true);
  await expectToolbarInPanel(page);
  await page.screenshot({ path: test.info().outputPath('mobile-toolbar.png') });
});

test('the final entry remains reachable with long details, loading skeletons, scrolling, and a shorter viewport', async ({ page }) => {
  await openWorkspace(page);
  const finishRead = await interceptEntryReads(page);
  for (const [index, number] of [36, 35].entries()) {
    await page.evaluate((sticky) => window.scrollTo(0, sticky ? innerHeight / 2 : 0), index > 0);
    await scrollEntryListToEnd(page);
    await expectFinalEntryVisible(page);
    await page.screenshot({ path: test.info().outputPath(index === 0 ? 'desktop-initial.png' : 'desktop-sticky.png') });
    await entryButton(page, number).click();
    await expect(page.getByRole('status').filter({ hasText: "Loading…" })).toBeVisible();
    await scrollEntryListToEnd(page);
    await expectFinalEntryVisible(page);
    await finishRead();
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue(`条目 ${number}`);
    await scrollEntryListToEnd(page);
    await expectFinalEntryVisible(page);
  }
  await page.setViewportSize({ width: 1600, height: 600 });
  await scrollEntryListToEnd(page);
  await expectFinalEntryVisible(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await scrollEntryListToEnd(page);
  const geometry = await expectFinalEntryVisible(page);
  await test.info().attach('short-final-geometry', { body: JSON.stringify(geometry, null, 2), contentType: 'application/json' });
  await page.screenshot({ path: test.info().outputPath('desktop-short.png') });
});

test.describe('long regex expressions', () => {
  test('the readonly source keeps the expression inside the panel and scrolls to its end', async ({ context }) => {
    const { page, close } = await openRegexFixture(context);
    try {
      await page.getByText('View source', { exact: true }).click();
      const source = page.getByRole('article', { name: regexFixtureScriptName, exact: true }).locator('details pre');
      await expect(source).toBeVisible();

      for (const viewport of [
        { width: 1600, height: 900, label: 'desktop' },
        { width: 1024, height: 900, label: 'compact' },
        { width: 390, height: 700, label: 'narrow' },
      ]) {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        const layout = await panelContainment(source);
        expect(layout.control.left, `${viewport.label}: source starts inside the panel`).toBeGreaterThanOrEqual(layout.panel.left - 1);
        expect(layout.control.right, `${viewport.label}: source ends inside the panel`).toBeLessThanOrEqual(layout.panel.right + 1);
        expect(layout.panel.right, `${viewport.label}: panel stays inside the viewport`).toBeLessThanOrEqual(layout.viewportRight + 1);
        const scroll = await source.evaluate((element) => {
          element.scrollLeft = element.scrollWidth;
          return { scrollLeft: element.scrollLeft, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth };
        });
        expect(scroll.scrollWidth, `${viewport.label}: the expression overflows the source view internally`).toBeGreaterThan(scroll.clientWidth);
        expect(scroll.scrollLeft, `${viewport.label}: the source view scrolls to the end`).toBeGreaterThan(0);
      }
    } finally {
      await close();
    }
  });

  test('the readonly source preserves the exact expression bytes', async ({ context }) => {
    const { page, close } = await openRegexFixture(context);
    try {
      await page.getByText('View source', { exact: true }).click();
      const text = await page.getByRole('article', { name: regexFixtureScriptName, exact: true }).locator('details pre').textContent();
      const source = JSON.parse(text ?? '') as { content: { findRegex: string } };
      expect(source.content.findRegex).toBe(regexFixtureExpression);
    } finally {
      await close();
    }
  });
});

test('narrow screens can reach the final entry and return from its detail to the list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await openWorkspace(page, true);
  const finishRead = await interceptEntryReads(page);
  const last = entryButton(page, 36);
  await last.scrollIntoViewIfNeeded();
  const lastBox = await last.boundingBox();
  // Rows keep one 3.25 rem height at every width.
  expect(Math.abs(lastBox!.height - 52)).toBeLessThanOrEqual(0.5);
  await expectFullyReachable(last);
  await page.screenshot({ path: test.info().outputPath('mobile-list-end.png') });
  await last.click();
  await expect(page.getByRole('status').filter({ hasText: "Loading…" })).toBeVisible();
  await finishRead();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue('条目 36');
  await expect(last).toBeHidden();
  await page.screenshot({ path: test.info().outputPath('mobile-detail.png') });
  await page.getByRole('button', { name: "Entries", exact: true }).click();
  await last.scrollIntoViewIfNeeded();
  await expectFullyReachable(last);
  await expect(page.getByLabel("Name", { exact: true })).toBeHidden();
});
