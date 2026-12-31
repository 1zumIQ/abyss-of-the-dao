import { expect, test, type Page } from '@playwright/test';
import { startBrowserResourceProbe, writeBenchmark, type BenchmarkMetric } from '@daoyuan/config/testing/benchmark';
import {
  CARD_SELECTOR,
  expectNoOverlap,
  settleCards,
  type WikiCardFrame,
} from './fixtures/wiki-gallery-cards';
import { nextFrames } from './fixtures/settle';

type SampleFrame = {
  /** Milliseconds since the sample started. */
  time: number;
  scrollY: number;
  /** WAAPI animations acting on a mounted card. */
  cardAnimations: number;
  /** Of those, the ones that tween a transform — the reorder FLIP itself. */
  flips: number;
  /** Of those, the opacity-only ones: cards entering the mounted window. */
  fades: number;
};

type SampleReport = {
  label: string;
  frames: SampleFrame[];
  longTasks: number[];
  longTaskSupported: boolean;
};

declare global {
  interface Window {
    wikiGallerySample: SampleReport | null;
  }
}

/** At 4x slowdown, sort peaks were 207–279 ms and filter peaks 294–326 ms.
 * Report the historical 450 ms target independently of the animation checks. */
const LONG_TASK_BUDGET_MS = 450;
/** At 4x slowdown, peaks were 93–266 ms under local dev load versus a 519 ms baseline. */
const SCROLL_FRAME_GAP_BUDGET_MS = 400;

test.use({ isMobile: false, hasTouch: false, viewport: { width: 1730, height: 1000 } });

async function openGallery(page: Page) {
  await page.goto('/v54');
  const grid = page.getByRole('region').filter({ has: page.getByRole('article') });
  await expect(grid).toBeVisible();
  await expect(grid).not.toHaveAttribute('aria-busy', 'true');
  await expect.poll(() => grid.getByRole('article').count()).toBeGreaterThan(12);
  await page.evaluate(() => document.fonts.ready);
  // The reveal/measure pass has to be over before a reorder measurement means
  // anything: cards start animating only from a settled frame.
  const settled = await settleCards(page);
  expect(settled.length).toBeGreaterThan(12);
}

/** Samples frames and long tasks around one interaction, from inside the page. */
async function sampleInteraction(
  page: Page,
  label: string,
  act: () => Promise<void>,
): Promise<SampleReport> {
  await page.evaluate(({ cardSelector, label }) => {
    const frames: SampleFrame[] = [];
    const longTasks: number[] = [];
    const longTaskSupported = globalThis.PerformanceObserver?.supportedEntryTypes.includes('longtask') ?? false;
    const observer = !longTaskSupported
      ? null
      : new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) longTasks.push(entry.duration);
      });
    observer?.observe({ entryTypes: ['longtask'] });
    const start = performance.now();
    window.wikiGallerySample = null;
    let animated = false;
    let settledFrames = 0;

    const sample = () => {
      const time = performance.now() - start;
      let cardAnimations = 0;
      let flips = 0;
      let fades = 0;
      for (const animation of document.getAnimations()) {
        // CSS transitions (the hover lift) and CSS animations are the card's own
        // feedback, not a reorder: the reorder FLIP and its fade-in are the
        // script-driven animations, which carry neither attribute.
        if ('transitionProperty' in animation || 'animationName' in animation) continue;
        const effect = animation.effect;
        if (!(effect instanceof KeyframeEffect)) continue;
        const target = effect.target;
        if (!(target instanceof Element) || !target.matches(cardSelector)) continue;
        cardAnimations += 1;
        if (effect.getKeyframes().some((frame) => (
          typeof frame.transform === 'string' && frame.transform !== 'none'
        ))) flips += 1;
        else fades += 1;
      }
      frames.push({ time, scrollY: window.scrollY, cardAnimations, flips, fades });
      if (cardAnimations > 0) {
        animated = true;
        settledFrames = 0;
      } else if (animated) {
        settledFrames += 1;
      }
      if (!animated || settledFrames < 2) {
        requestAnimationFrame(sample);
        return;
      }
      if (observer) {
        for (const entry of observer.takeRecords()) longTasks.push(entry.duration);
        observer.disconnect();
      }
      window.wikiGallerySample = { label, frames, longTasks, longTaskSupported };
    };
    requestAnimationFrame(sample);
  }, { cardSelector: CARD_SELECTOR, label });

  await act();
  await expect.poll(
    () => page.evaluate(() => window.wikiGallerySample?.label ?? null),
    { timeout: 10_000 },
  ).toBe(label);
  const report = await page.evaluate(() => window.wikiGallerySample);
  if (!report) throw new Error(`Sample for ${label} was not recorded`);
  return report;
}

function slowestFrameGap(frames: readonly SampleFrame[]): number {
  return Math.max(0, ...frameGaps(frames));
}

function frameGaps(frames: readonly SampleFrame[]): number[] {
  return frames.slice(1).map((frame, index) => frame.time - frames[index]!.time);
}

function summarize(sample: SampleReport) {
  return {
    animatedFrames: sample.frames.filter((frame) => frame.cardAnimations > 0).length,
    flipFrames: sample.frames.filter((frame) => frame.flips > 0).length,
    fadeFrames: sample.frames.filter((frame) => frame.fades > 0).length,
    peakFlips: Math.max(0, ...sample.frames.map((frame) => frame.flips)),
    maxLongTask: Math.round(Math.max(0, ...sample.longTasks)),
    maxFrameGap: Math.round(slowestFrameGap(sample.frames) * 10) / 10,
  };
}

function assertInteractionBehavior(report: SampleReport, cards: readonly WikiCardFrame[]): void {
  expect(report.frames.at(-1)?.cardAnimations, `${report.label} left animations running`).toBe(0);
  expect(
    report.frames.every((frame) => Math.abs(frame.scrollY - report.frames[0].scrollY) < 1),
    `${report.label} moved the reader`,
  ).toBe(true);
  expectNoOverlap(cards);
}

/** Records only for the duration of the wheel input instead of a fixed quiet window. */
async function sampleScroll(page: Page): Promise<readonly SampleFrame[]> {
  const recording = await page.evaluateHandle((cardSelector) => {
    const startedAt = performance.now();
    const frames: SampleFrame[] = [];
    const sample = (time: number) => {
      let cardAnimations = 0;
      for (const animation of document.getAnimations()) {
        if ('transitionProperty' in animation || 'animationName' in animation) continue;
        const effect = animation.effect;
        if (!(effect instanceof KeyframeEffect)) continue;
        const target = effect.target;
        if (target instanceof Element && target.matches(cardSelector)) cardAnimations += 1;
      }
      frames.push({
        time: time - startedAt,
        scrollY: window.scrollY,
        cardAnimations,
        flips: 0,
        fades: 0,
      });
      nextFrame = requestAnimationFrame(sample);
    };
    let nextFrame = requestAnimationFrame(sample);
    return () => {
      cancelAnimationFrame(nextFrame);
      return frames;
    };
  }, CARD_SELECTOR);
  const start = await page.evaluate(() => window.scrollY);
  await page.mouse.move(1240, 520);
  for (let step = 0; step < 8; step += 1) {
    await page.mouse.wheel(0, 240);
    await nextFrames(page);
  }
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(start);
  await nextFrames(page, 2);
  return recording.evaluate((stop) => stop());
}

function longTaskMetrics(sample: SampleReport): BenchmarkMetric[] {
  expect(sample.longTaskSupported, 'Chromium must expose Long Tasks for this benchmark').toBe(true);
  return (sample.longTasks.length > 0 ? sample.longTasks : [0]).map((value) => ({
    name: `${sample.label}-long-task`,
    unit: 'ms',
    value,
    targetMs: LONG_TASK_BUDGET_MS,
    throttle: 4,
  }));
}

/** FLIP owns sort/filter reflow without jumping cards, shifting the reading
 * position, leaving overlap or producing long blocking tasks. */
test('a reorder tweens the cards instead of teleporting them', { tag: '@performance-budget' }, async ({ page, browserName }) => {
  const resourceProbe = await startBrowserResourceProbe(page);
  await openGallery(page);
  if (browserName === 'chromium') {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  }

  const report: Record<string, unknown> = {};
  // Logged as each sample lands: a failing assertion must still show what was
  // measured up to that point.
  const record = (sample: SampleReport) => {
    report[sample.label] = summarize(sample);
    console.log('wiki-gallery-reorder-report', JSON.stringify(report, null, 2));
  };

  // The first switch to an order loads that order's data, which a development
  // server compiles on demand. Switch there and back once, so the sample below
  // measures the reorder rather than the load.
  const sortOrders = page.getByRole('radio');
  const checkedIndex = await sortOrders.evaluateAll((radios) => radios.findIndex((radio) => (
    radio.getAttribute('aria-checked') === 'true' || (radio as HTMLInputElement).checked
  )));
  const initialOrder = sortOrders.nth(checkedIndex);
  const targetOrder = sortOrders.nth(checkedIndex === 0 ? 1 : 0);
  await targetOrder.click();
  await expect(targetOrder).toBeChecked();
  await settleCards(page);
  await initialOrder.click();
  await expect(initialOrder).toBeChecked();
  await settleCards(page);

  // Sorting replaces the mounted window; movement and fade-in both demonstrate managed reflow.
  const sortSample = await sampleInteraction(page, 'sort', async () => {
    await targetOrder.click();
  });
  const sortCards = await settleCards(page);
  record(sortSample);
  expect(
    sortSample.frames.filter((frame) => frame.cardAnimations > 0).length,
    'the sort switch did not animate the reorder',
  ).toBeGreaterThan(0);
  assertInteractionBehavior(sortSample, sortCards);

  // Filtering retains surviving cards, which must show a real position transition.
  const filterSample = await sampleInteraction(page, 'filter', async () => {
    // Nothing is ticked while a group lets everyone pass. The second box is the second gender.
    await page.getByRole('checkbox').nth(1).check();
  });
  const filterCards = await settleCards(page);
  record(filterSample);
  expect(
    filterSample.frames.filter((frame) => frame.flips > 0).length,
    'the filter switch did not tween the surviving cards',
  ).toBeGreaterThan(0);
  assertInteractionBehavior(filterSample, filterCards);

  // Scrolling moves the mounted window without reordering or card transitions.
  // Frame capture must not worsen its frame interval.
  // The wheel has to act on the reading area: the filter panel is its own
  // scroll container and would swallow the burst.
  const scrollFrames = await sampleScroll(page);
  expect(
    scrollFrames.filter((frame) => frame.cardAnimations > 0).length,
    'scrolling was mistaken for a reorder',
  ).toBe(0);
  expect(scrollFrames.length, 'scrolling must produce frame samples').toBeGreaterThan(1);
  const metrics: BenchmarkMetric[] = [
    ...longTaskMetrics(sortSample),
    ...longTaskMetrics(filterSample),
    ...frameGaps(scrollFrames).map((value) => ({
      name: 'scroll-frame-gap',
      unit: 'ms' as const,
      value,
      targetMs: SCROLL_FRAME_GAP_BUDGET_MS,
      throttle: 4,
    })),
  ];
  console.log('wiki-gallery-reorder-benchmark', JSON.stringify({ metrics }));
  await writeBenchmark(page, 'wiki-gallery-reorder', metrics, await resourceProbe.stop());
});
