import { expect, test, type Page } from '@playwright/test';
import {
  expectNoOverlap,
  settleCards,
  type WikiCardFrame,
} from './fixtures/wiki-gallery-cards';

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
};

declare global {
  interface Window {
    wikiGallerySample: SampleReport | null;
    wikiGalleryCardCount: number;
  }
}

const SAMPLE_MS = 1_800;
/** The tail of the sample that must be at rest: an interaction under 4× CPU
 * throttling can commit a beat late, and that is not "left animating". */
const SETTLE_WINDOW_MS = 600;
const CARD_SELECTOR = 'section[aria-label="人物列表"] article';
/** 4× 降速下的实测峰值:排序 207–221ms、筛选 305–311ms。450ms 是"不得演变成
 * 卡顿级长任务"的守护线。 */
const LONG_TASK_BUDGET_MS = 450;
/** 4× 降速下的实测峰值 103–108ms。 */
const SCROLL_FRAME_GAP_BUDGET_MS = 350;

test.use({ isMobile: false, hasTouch: false, viewport: { width: 1730, height: 1000 } });

async function openGallery(page: Page) {
  await page.goto('/v54');
  const grid = page.getByRole('region', { name: '人物列表', exact: true });
  await expect(grid).toBeVisible();
  await expect(grid).not.toHaveAttribute('aria-busy', 'true');
  await expect.poll(() => grid.getByRole('article').count()).toBeGreaterThan(12);
  await page.evaluate(() => document.fonts.ready);
  // The reveal/measure pass has to be over before a reorder measurement means
  // anything: cards start animating only from a settled frame.
  const settled = await settleCards(page);
  expect(settled.length).toBeGreaterThan(12);
  return grid;
}

/** Samples frames and long tasks around one interaction, from inside the page. */
async function sampleInteraction(
  page: Page,
  label: string,
  act: () => Promise<void>,
): Promise<SampleReport> {
  await page.evaluate(({ cardSelector, label, sampleMs }) => {
    const frames: SampleFrame[] = [];
    const longTasks: number[] = [];
    const observer = typeof PerformanceObserver === 'undefined'
      ? null
      : new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) longTasks.push(entry.duration);
      });
    observer?.observe({ entryTypes: ['longtask'] });
    const start = performance.now();
    window.wikiGallerySample = null;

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
      if (time < sampleMs) {
        requestAnimationFrame(sample);
        return;
      }
      observer?.disconnect();
      window.wikiGallerySample = { label, frames, longTasks };
    };
    requestAnimationFrame(sample);
  }, { cardSelector: CARD_SELECTOR, label, sampleMs: SAMPLE_MS });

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
  return frames.reduce((value, frame, index) => (
    index === 0 ? value : Math.max(value, frame.time - frames[index - 1].time)
  ), 0);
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

function assertInteractionBudget(report: SampleReport, cards: readonly WikiCardFrame[]): void {
  const quiet = report.frames.filter((frame) => frame.time > SAMPLE_MS - SETTLE_WINDOW_MS);
  expect(
    Math.max(0, ...quiet.map((frame) => frame.cardAnimations)),
    `${report.label} left animations running`,
  ).toBe(0);
  expect(
    report.frames.every((frame) => Math.abs(frame.scrollY - report.frames[0].scrollY) < 1),
    `${report.label} moved the reader`,
  ).toBe(true);
  expectNoOverlap(cards);
  const maxLongTask = Math.max(0, ...report.longTasks);
  expect(maxLongTask, `${report.label} blocked the main thread`).toBeLessThan(LONG_TASK_BUDGET_MS);
}

/** 排序与筛选切换都必须由 FLIP 接管,而不是让卡片瞬移;两处都不许搬走阅读位置、
 * 不许留下重叠,也不许出现卡顿级长任务。 */
test('a reorder tweens the cards instead of teleporting them', async ({ page }) => {
  await openGallery(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

  const report: Record<string, unknown> = {};
  // Logged as each sample lands: a failing assertion must still show what was
  // measured up to that point.
  const record = (sample: SampleReport) => {
    report[sample.label] = summarize(sample);
    console.log('wiki-gallery-reorder-report', JSON.stringify(report, null, 2));
  };

  // 排序切换:挂载窗口整批换代,位移补间与淡入都算"重排被接管"。
  const sortSample = await sampleInteraction(page, 'sort-legacy', async () => {
    await page.getByRole('radio', { name: '传统排序' }).click();
  });
  const sortCards = await settleCards(page);
  record(sortSample);
  expect(
    sortSample.frames.filter((frame) => frame.cardAnimations > 0).length,
    'the sort switch did not animate the reorder',
  ).toBeGreaterThan(0);
  assertInteractionBudget(sortSample, sortCards);

  // 筛选切换:留下的人必然还在挂载窗口里,所以这里必须出现真正的位移补间。
  const filterSample = await sampleInteraction(page, 'filter-gender', async () => {
    await page.getByRole('checkbox', { name: '男' }).click();
  });
  const filterCards = await settleCards(page);
  record(filterSample);
  expect(
    filterSample.frames.filter((frame) => frame.flips > 0).length,
    'the filter switch did not tween the surviving cards',
  ).toBeGreaterThan(0);
  assertInteractionBudget(filterSample, filterCards);

  // 滚动只移动挂载窗口,不是重排:它不该触发任何卡片补间,且帧间隔不因新增的
  // 帧捕获而退化。
  const scrollSample = await sampleInteraction(page, 'scroll', async () => {
    // The wheel has to act on the reading area: the filter panel is its own
    // scroll container and would swallow the burst.
    await page.mouse.move(1240, 520);
    for (let step = 0; step < 8; step += 1) {
      await page.mouse.wheel(0, 240);
      await page.waitForTimeout(60);
    }
  });
  record(scrollSample);
  expect(
    scrollSample.frames.filter((frame) => frame.cardAnimations > 0).length,
    'scrolling was mistaken for a reorder',
  ).toBe(0);
  expect(slowestFrameGap(scrollSample.frames), 'Scrolling regressed with the reorder frame capture')
    .toBeLessThan(SCROLL_FRAME_GAP_BUDGET_MS);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});
