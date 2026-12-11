import { translate } from '@daoyuan/i18n/core';
import { registryMessages } from '../src/messages/index';
import { expect, test, type Page } from '@playwright/test';
import { compileFixtureStyles, startStaticReactSpa, type StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';
import { expectNoOverlap, stubDirectoryCardImages, type DirectoryCardRect } from './fixtures/directory-cards';

type Frame = { time: number; cards: DirectoryCardRect[]; scrollY: number; overflow: boolean };
declare global {
  interface Window {
    masonryFrames: Frame[];
    masonryFramesDone: boolean;
    sidebarExpandedStates: string[];
  }
}

const toggleSidebar = 'Toggle directory sidebar';
const publicContent = translate(registryMessages, 'en', 'public_content');

let fixture: StaticReactSpa;
test.use({ isMobile: false, hasTouch: false, viewport: { width: 1440, height: 1000 } });
test.beforeAll(async () => {
  fixture = await startStaticReactSpa({
    directory: new URL('./fixtures/masonry/', import.meta.url),
    conditions: ['cloudflare', 'style'],
    compiledStyles: await compileFixtureStyles(new URL('./styles.css', import.meta.url)),
  });
});
test.afterAll(async () => { await fixture?.close(); });

async function openDirectory(page: Page) {
  await stubDirectoryCardImages(page, 'https://masonry.example');
  await page.goto(fixture.origin);
  await expect(page.getByRole('heading', { name: '120 public items' })).toBeVisible();
  const content = page.getByRole('region', { name: publicContent, exact: true });
  await expect.poll(() => content.getByRole('article').count()).toBeGreaterThan(12);
  expect(await content.getByRole('article').count()).toBeLessThan(120);
  await page.evaluate(() => document.fonts.ready);
  return page.getByRole('button', { name: toggleSidebar });
}

test('a directory card lifts on desktop hover', async ({ page }) => {
  await openDirectory(page);
  const card = page.getByRole('article').first();
  const top = () => card.evaluate((element) => element.getBoundingClientRect().top);
  const restingTop = await top();
  await card.hover();
  await expect.poll(top).toBeLessThan(restingTop);
});

async function sampleNextClick(page: Page) {
  await page.getByRole('button', { name: toggleSidebar }).evaluate((button, regionName) => {
    button.addEventListener('click', () => {
      window.masonryFrames = [];
      window.masonryFramesDone = false;
      const start = performance.now();
      const sample = () => {
        window.masonryFrames.push({
          time: performance.now() - start,
          scrollY: window.scrollY,
          overflow: document.documentElement.scrollWidth > innerWidth,
          cards: Array.from(document.querySelectorAll(`section[aria-label="${CSS.escape(regionName)}"] article`), (card) => {
            const { x, y, width, height } = card.getBoundingClientRect();
            return { key: card.querySelector('h2 a')?.getAttribute('href') ?? '', x, y, width, height };
          }),
        });
        // Sample for a second, then until the reflow's own animations end: under
        // CPU throttling on a slow machine the last cards can still be moving at
        // one second, and a mid-flight transform is not a settled layout.
        const elapsed = performance.now() - start;
        const moving = document.getAnimations().some((animation) => (
          animation.effect instanceof KeyframeEffect
          && animation.effect.target instanceof Element
          && animation.effect.target.classList.contains('c-grid-reflow-item')
        ));
        if (elapsed < 1000 || (moving && elapsed < 3000)) requestAnimationFrame(sample);
        else window.masonryFramesDone = true;
      };
      sample();
    }, { once: true });
  }, publicContent);
}

test('many cards move with the sidebar before changing columns and settle without gaps or overlap', async ({ page }) => {
  const toggle = await openDirectory(page);
  const topbarPosition = await toggle.boundingBox();
  for (let index = 0; index < 2; index += 1) {
    await sampleNextClick(page);
    await toggle.click();
    await expect.poll(() => page.evaluate(() => window.masonryFramesDone)).toBe(true);
    const frames = await page.evaluate(() => window.masonryFrames);
    const start = frames[0];
    const first = start.cards[0];
    const second = start.cards[1];
    // The first visible rows must contain substantially more than three cards.
    expect(start.cards.filter((card) => card.y < 1000 && card.y + card.height > 0).length).toBeGreaterThan(6);
    // The slide starts about 40–50ms after the click, so a fixed sample time can land on the last still frame.
    // Take the first frame that has moved, and require it early enough to precede the column change.
    const movedFrom = (frame: Frame) => {
      const card = frame.cards.find(({ key }) => key === first.key);
      return card !== undefined && Math.abs(card.x - first.x) > 1;
    };
    const lead = frames.find((frame) => frame.time > 0 && movedFrom(frame))!;
    expect(lead).toBeDefined();
    expect(lead.time).toBeLessThan(130);
    const leadFirst = lead.cards.find((card) => card.key === first.key)!;
    const leadSecond = lead.cards.find((card) => card.key === second.key)!;
    expect(Math.abs(leadFirst.width - first.width)).toBeLessThan(1);
    expect(Math.abs((leadSecond.x - leadFirst.x) - (second.x - first.x))).toBeLessThan(1);
    const final = frames.at(-1)!;
    expect(Math.abs(final.cards[0].width - first.width)).toBeGreaterThan(1);
    expect(frames.every((frame) => !frame.overflow)).toBe(true);
    expect(frames.every((frame) => frame.cards.length < 120)).toBe(true);
    expectNoOverlap(final.cards);
    // Keep the old visible window mounted throughout the column change.
    const initialVisible = start.cards.filter((card) => card.y < 1000 && card.y + card.height > 0);
    for (const frame of frames.filter((sample) => sample.time < 600)) {
      for (const card of initialVisible) expect(frame.cards.some((item) => item.key === card.key)).toBe(true);
    }
    expect(await toggle.boundingBox()).toEqual(topbarPosition);
  }
});

for (const scrollY of [0, 2000]) {
  test(`raw rapid clicks all reach the sidebar toggle with many cards at scroll ${scrollY}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const toggle = await openDirectory(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await toggle.focus();
    await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), scrollY);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrollY);
    const position = (await toggle.boundingBox())!;
    await toggle.evaluate((button) => {
      window.sidebarExpandedStates = [];
      new MutationObserver((records) => {
        window.sidebarExpandedStates.push(...records.map((record) => record.oldValue ?? 'missing'));
      }).observe(button, {
        attributes: true,
        attributeOldValue: true,
        attributeFilter: ['aria-expanded'],
      });
    });
    // Deliberately bypass locator actionability waits: real users can click
    // again while layout/animations are in flight. Do not await each state.
    for (let index = 0; index < 12; index += 1) {
      await page.mouse.click(position.x + position.width / 2, position.y + position.height / 2);
      // One painted frame between clicks: the next lands while the previous reflow is still animating.
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    }
    expect(await page.evaluate(() => window.sidebarExpandedStates))
      .toEqual(Array.from({ length: 12 }, (_, index) => String(index % 2 === 0)));
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await sampleNextClick(page);
    await page.mouse.click(position.x + position.width / 2, position.y + position.height / 2);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(await page.evaluate(() => window.sidebarExpandedStates))
      .toEqual(Array.from({ length: 13 }, (_, index) => String(index % 2 === 0)));
    await expect.poll(() => page.evaluate(() => window.masonryFramesDone)).toBe(true);
    const frames = await page.evaluate(() => window.masonryFrames);
    expect(frames.every((frame) => Math.abs(frame.scrollY - scrollY) < 1 && !frame.overflow)).toBe(true);
    expectNoOverlap(frames.at(-1)!.cards);
    expect(await toggle.boundingBox()).toEqual(position);
    await expect(toggle).toBeInViewport();
    if (scrollY > 0) {
      // The temporary reflow guard must release: intentional scrolling still
      // hides/reveals navigation after the sidebar has settled.
      await toggle.evaluate((button) => button.blur());
      await page.mouse.wheel(0, 500);
      await expect(toggle).not.toBeInViewport();
      await page.mouse.wheel(0, -200);
      await expect(toggle).toBeInViewport();
    }
    expect(errors).toEqual([]);
  });
}

test('reduced motion keeps the sidebar responsive and the many-card layout usable', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const toggle = await openDirectory(page);
  for (const expanded of [false, true, false]) {
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', String(expanded));
  }
  await expect(page.getByRole('region', { name: publicContent }).getByRole('article').first()).toBeVisible();
});
