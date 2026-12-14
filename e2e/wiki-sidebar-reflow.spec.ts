import { expect, test, type Page } from '@playwright/test';
import {
  wikiChrome as chrome,
  wikiFortune as fortune,
  wikiGallery as gallery,
  wikiGalleryState as galleryState,
  wikiLore as lore,
} from './fixtures/app-copy';
import {
  expectNoOverlap,
  settleCards,
  type WikiCardFrame,
} from './fixtures/wiki-gallery-cards';

type WikiFrame = { time: number; cards: WikiCardFrame[]; scroll: number; overflow: boolean };
declare global {
  interface Window {
    wikiSidebarExpandedStates: string[];
    wikiReflowFrames: WikiFrame[];
    wikiReflowDone: boolean;
  }
}

const filterToggleName = new RegExp(`^(?:${gallery('collapseCharacterFilters')}|${gallery('expandCharacterFilters')})$`, 'u');
const directoryToggleName = new RegExp(`^(?:${chrome('collapseDirectory')}|${chrome('expandDirectory')})$`, 'u');

test.use({ baseURL: process.env.WIKI_PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:3000',
  isMobile: false, hasTouch: false, viewport: { width: 1730, height: 1000 } });

for (const [catalog, path, emptyTitle, contentName] of [
  ['character', '/v55', galleryState('noMatchingCharacters'), null],
  ['lore', '/v55/lore', lore('noMatchingLore'), lore('loreContent')],
  ['fortune', '/v55/fortunes', fortune('noMatchingFortunes'), fortune('fortuneLibrary')],
] as const) {
  test(`empty ${catalog} results fill the desktop content area`, async ({ page }) => {
    // The empty state depends on hydration and the version's search data.
    test.setTimeout(60_000);
    await page.goto(`${path}?q=zz-no-matching-entry-zz`);
    const emptyState = page.getByRole('status', { name: emptyTitle });
    await expect(emptyState).toBeVisible({ timeout: 45_000 });
    const sidebar = contentName === null
      ? page.getByRole('region', { name: gallery('characterFilters') })
      : page.getByRole('complementary').filter({ has: page.getByRole('searchbox') });
    const panel = contentName === null
      ? emptyState
      : page.getByRole('region', { name: contentName }).filter({ has: emptyState });

    await expect.poll(async () => {
      const [sidebarBottom, panelBottom] = await Promise.all([
        sidebar.evaluate((element) => element.getBoundingClientRect().bottom),
        panel.evaluate((element) => element.getBoundingClientRect().bottom),
      ]);
      return Math.abs(sidebarBottom - panelBottom);
    }).toBeLessThan(1);
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(1);
  });
}

async function openGallery(page: Page) {
  await page.goto('/v54');
  const grid = page.getByRole('region', { name: gallery('characterList'), exact: true });
  await expect(grid).toBeVisible();
  await expect(grid).not.toHaveAttribute('aria-busy', 'true');
  await expect.poll(() => grid.getByRole('article').count()).toBeGreaterThan(12);
  await page.evaluate(() => document.fonts.ready);
  const toggle = page.getByRole('button', { name: filterToggleName });
  // A usable grid can still be entering. Measure sidebar interaction only after
  // the toggle and its ancestors have finished their entrance transforms.
  await toggle.evaluate(async (element) => {
    const animations: Animation[] = [];
    for (let owner: Element | null = element; owner; owner = owner.parentElement) {
      animations.push(...owner.getAnimations());
    }
    await Promise.allSettled(animations.map((animation) => animation.finished));
  });
  return toggle;
}

test('Tab skips a filter group while it fades out', async ({ page }) => {
  await openGallery(page);
  const toggle = page.getByRole('button', { name: galleryState('collapseFilterGroup'), exact: true }).first();
  const panel = page.locator(`id=${await toggle.getAttribute('aria-controls')}`);
  await toggle.press('Tab');
  expect(await panel.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  // Pause the exit in the commit that starts it. `animationstart` arrives a
  // frame later, and on a loaded machine the short fade can end before then.
  await panel.evaluate((element) => {
    const observer = new MutationObserver(() => {
      const animations = element.getAnimations();
      if (animations.length === 0) return;
      observer.disconnect();
      for (const animation of animations) animation.pause();
    });
    observer.observe(element, { attributeFilter: ['class'] });
  });
  await toggle.press('Enter');
  await expect.poll(() => panel.evaluate((element) => (
    element.getAnimations().some((animation) => animation.playState === 'paused')
  ))).toBe(true);
  await page.keyboard.press('Tab');
  expect(await panel.evaluate((element) => element.contains(document.activeElement))).toBe(false);
});

async function captureNextClick(page: Page) {
  const listName = gallery('characterList');
  await page.getByRole('button', { name: filterToggleName }).evaluate((button, listName) => {
    button.addEventListener('click', () => {
      window.wikiReflowFrames = [];
      window.wikiReflowDone = false;
      const started = performance.now();
      const sample = () => {
        window.wikiReflowFrames.push({ time: performance.now() - started, scroll: scrollY,
          overflow: document.documentElement.scrollWidth > innerWidth,
          cards: Array.from(document.querySelectorAll(`[aria-label="${listName}"] article`), (card) => {
            const { x, y, width, height } = card.getBoundingClientRect();
            return { key: card.querySelector('h2')?.textContent ?? '', x, y, width, height };
          }),
        });
        if (performance.now() - started < 1100) requestAnimationFrame(sample);
        else window.wikiReflowDone = true;
      };
      sample();
    }, { once: true });
  }, listName);
}

test('Wiki uses the same delayed live reflow without losing visible characters', async ({ page }) => {
  const toggle = await openGallery(page);
  for (let index = 0; index < 2; index += 1) {
    await captureNextClick(page);
    await toggle.click();
    await expect.poll(() => page.evaluate(() => window.wikiReflowDone)).toBe(true);
    const frames = await page.evaluate(() => window.wikiReflowFrames);
    const start = frames[0];
    const viewportHeight = page.viewportSize()!.height;
    const initialVisible = start.cards.filter((card) => card.y < viewportHeight && card.y + card.height > 0);
    expect(initialVisible.length).toBeGreaterThan(6);
    // The reflow leads with movement: the first card moves before it resizes.
    const first = start.cards[0];
    const lead = frames.map((frame) => frame.cards.find((card) => card.key === first.key))
      .find((card) => card !== undefined && Math.abs(card.x - first.x) > 1);
    expect(lead, 'the first card moves during the reflow').toBeDefined();
    expect(Math.abs(lead!.width - first.width)).toBeLessThan(1);
    for (const frame of frames.filter((sample) => sample.time < 600)) {
      for (const card of initialVisible) expect(frame.cards.some((item) => item.key === card.key)).toBe(true);
    }
    expect(frames.every((frame) => !frame.overflow)).toBe(true);
    expectNoOverlap(await settleCards(page));
  }
});

// Scrolled, so the burst also proves the reflow keeps the reading position;
// at the top of the page there is no scroll for it to move.
for (const top of [1800]) {
  test(`Wiki accepts every rapid click at scroll ${top} and releases the scroll guard`, async ({ page }) => {
    // Thirteen clicks at 4x slowdown against the development server took 35–49 s
    // on a 4-core cloud VM.
    test.setTimeout(90_000);
    const toggle = await openGallery(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await toggle.focus();
    await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), top);
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(top);
    const position = (await toggle.boundingBox())!;
    await toggle.evaluate((button) => {
      window.wikiSidebarExpandedStates = [];
      new MutationObserver((records) => {
        window.wikiSidebarExpandedStates.push(...records.map((record) => record.oldValue ?? 'missing'));
      }).observe(button, {
        attributes: true,
        attributeOldValue: true,
        attributeFilter: ['aria-expanded'],
      });
    });
    for (let index = 0; index < 12; index += 1) {
      await page.mouse.click(position.x + position.width / 2, position.y + position.height / 2);
      // Click again as soon as this press registers, while the reflow it began is still running.
      await expect.poll(() => page.evaluate(() => window.wikiSidebarExpandedStates.length)).toBe(index + 1);
    }
    expect(await page.evaluate(() => window.wikiSidebarExpandedStates))
      .toEqual(Array.from({ length: 12 }, (_, index) => String(index % 2 === 0)));
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await captureNextClick(page);
    await page.mouse.click(position.x + position.width / 2, position.y + position.height / 2);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(() => page.evaluate(() => window.wikiReflowDone)).toBe(true);
    const frames = await page.evaluate(() => window.wikiReflowFrames);
    expect(frames.every((frame) => Math.abs(frame.scroll - top) < 1 && !frame.overflow)).toBe(true);
    expectNoOverlap(await settleCards(page));
    expect(await page.evaluate(() => scrollY)).toBe(top);
    expect(await toggle.boundingBox()).toEqual(position);
    if (top > 0) {
      await toggle.evaluate((button) => button.blur());
      await page.mouse.wheel(0, 500);
      await expect(toggle).not.toBeInViewport();
      await page.mouse.wheel(0, -200);
      await expect(toggle).toBeInViewport();
    }
  });
}

// Lore and Fortunes share this header toggle and its sidebar state.
for (const route of ['/v54/lore']) {
  test(`Wiki directory sidebar is interruptible on ${route}`, async ({ page }) => {
    await page.goto(route);
    const toggle = page.getByRole('button', { name: directoryToggleName });
    await expect(page.getByRole('button', {
      name: /^Notifications(?:, \d+ unread)?$/u,
    })).toBeEnabled();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.evaluate((button) => {
      window.wikiSidebarExpandedStates = [];
      new MutationObserver((records) => {
        window.wikiSidebarExpandedStates.push(...records.map((record) => record.oldValue ?? 'missing'));
      }).observe(button, {
        attributes: true,
        attributeOldValue: true,
        attributeFilter: ['aria-expanded'],
      });
    });
    const position = (await toggle.boundingBox())!;
    for (let index = 0; index < 12; index += 1) {
      await page.mouse.click(position.x + position.width / 2, position.y + position.height / 2);
      // Click again as soon as this press registers, while the reflow it began is still running.
      await expect.poll(() => page.evaluate(() => window.wikiSidebarExpandedStates.length)).toBe(index + 1);
    }
    expect(await page.evaluate(() => window.wikiSidebarExpandedStates))
      .toEqual(Array.from({ length: 12 }, (_, index) => String(index % 2 !== 0)));
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(await toggle.boundingBox()).toEqual(position);
  });
}
