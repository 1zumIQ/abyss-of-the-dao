import { expect, test, type Locator, type Page } from '@playwright/test';

import { startEntryLayoutFixture } from '../apps/workshop/tooling/browser-fixtures/entry-layout/server';
import type { StaticReactSpa } from '../apps/workshop/tooling/browser-fixtures/navigation/static-react-spa';

let fixture: StaticReactSpa;
test.use({ isMobile: false, hasTouch: false, viewport: { width: 1600, height: 900 } });
test.beforeAll(async () => {
  fixture = await startEntryLayoutFixture();
});
test.afterAll(async () => { await fixture?.close(); });

async function openWorkspace(page: Page, listOnly = false) {
  await page.goto(`${fixture.origin}/workshop/drafts/layout/entries${listOnly ? '?list' : ''}`);
  await expect(page.getByRole('heading', { name: 'Content entries', exact: true })).toBeVisible();
  if (!listOnly) await expect(page.getByLabel("Worldbook name", { exact: true })).toHaveValue('条目 1');
  await page.evaluate(() => document.fonts.ready);
}

function entryButton(page: Page, number: number) {
  return page.getByRole('region', { name: "Worldbook and character order", exact: true })
    .getByRole('button', { name: `Worldbook 条目 ${number}`, exact: true });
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
  const row = await page.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Worldbook 条目 36', exact: true }) }).boundingBox();
  const controls = await Promise.all(["Drag to reorder 条目 36", 'Move 条目 36 up', 'Move 条目 36 down'].map(async (name) => ({
    name,
    bounds: await page.getByRole('button', { name, exact: true }).boundingBox(),
  })));
  const header = await page.getByRole('banner', { name: 'Workshop navigation', exact: true }).boundingBox();
  const title = await page.getByRole('heading', { name: 'Content entries', exact: true }).boundingBox();
  return { ...detail, row, controls, header, title };
}

async function expectFinalEntryVisible(page: Page) {
  const last = entryButton(page, 36);
  await waitForStableEntryGeometry(last);
  await expectFullyReachable(last);
  for (const name of ["Drag to reorder 条目 36", 'Move 条目 36 up', 'Move 条目 36 down']) {
    await expectFullyReachable(page.getByRole('button', { name, exact: true }));
  }
  const geometry = await inspectFinalEntryGeometry(page);
  expect(geometry.texts.every((text) => text.fullyVisible), 'the final entry label and type must not be clipped').toBe(true);
  expect(geometry.row).not.toBeNull();
  expect(geometry.pane).not.toBeNull();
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

async function expectHeaderAlignment(page: Page) {
  const workspace = page.getByRole('region', { name: 'Content entries', exact: true });
  const title = page.getByRole('heading', { name: 'Content entries', exact: true });
  const action = page.getByRole('button', { name: "Import Tavern JSON", exact: true });
  const [workspaceBox, titleBox, actionBox] = await Promise.all([
    workspace.boundingBox(), title.boundingBox(), action.boundingBox(),
  ]);
  expect(workspaceBox).not.toBeNull();
  expect(titleBox).not.toBeNull();
  expect(actionBox).not.toBeNull();
  expect(Math.abs(actionBox!.x + actionBox!.width - workspaceBox!.x - workspaceBox!.width)).toBeLessThan(2);
  expect(Math.abs(titleBox!.y + titleBox!.height / 2 - actionBox!.y - actionBox!.height / 2)).toBeLessThan(2);
}

test('entry header keeps the import action at the right edge and centered with the title', async ({ page }) => {
  await openWorkspace(page);
  await expectHeaderAlignment(page);
  await page.screenshot({ path: test.info().outputPath('desktop-header.png') });
  await page.getByRole('button', { name: "Bulk selection", exact: true }).click();
  await expect(page.getByRole('button', { name: "Import Tavern JSON", exact: true })).toBeHidden();
  await page.getByRole('button', { name: "Exit bulk selection", exact: true }).click();
  await expectHeaderAlignment(page);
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
    await expect(page.getByRole('status').filter({ hasText: "Loading entry…" })).toBeVisible();
    await scrollEntryListToEnd(page);
    await expectFinalEntryVisible(page);
    await finishRead();
    await expect(page.getByLabel("Worldbook name", { exact: true })).toHaveValue(`条目 ${number}`);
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

test('narrow screens can reach the final entry and return from its detail to the list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await openWorkspace(page, true);
  const finishRead = await interceptEntryReads(page);
  const last = entryButton(page, 36);
  await last.scrollIntoViewIfNeeded();
  await expectFullyReachable(last);
  await page.screenshot({ path: test.info().outputPath('mobile-list-end.png') });
  await last.click();
  await expect(page.getByRole('status').filter({ hasText: "Loading entry…" })).toBeVisible();
  await finishRead();
  await expect(page.getByLabel("Worldbook name", { exact: true })).toHaveValue('条目 36');
  await expect(last).toBeHidden();
  await page.screenshot({ path: test.info().outputPath('mobile-detail.png') });
  await page.getByRole('button', { name: "Back", exact: true }).click();
  await last.scrollIntoViewIfNeeded();
  await expectFullyReachable(last);
  await expect(page.getByLabel("Worldbook name", { exact: true })).toBeHidden();
});
