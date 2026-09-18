import { expect, test, type Page } from '@playwright/test';
import { startStaticReactSpa, type StaticReactSpa } from '../apps/workshop/tooling/browser-fixtures/navigation/static-react-spa';
import type {
  SampleFrame,
  SampleReport,
} from '../apps/workshop/tooling/browser-fixtures/directory-interaction/instrumentation';
import { expectNoOverlap, stubDirectoryCardImages } from './fixtures/workshop-directory-cards';

let fixture: StaticReactSpa;
test.use({ isMobile: false, hasTouch: false, viewport: { width: 390, height: 844 } });
test.beforeAll(async () => {
  fixture = await startStaticReactSpa({
    directory: new URL('../apps/workshop/tooling/browser-fixtures/directory-interaction/', import.meta.url),
    conditions: ['cloudflare', 'style'],
    stylesheet: new URL('../apps/workshop/src/app/globals.css', import.meta.url),
  });
});
test.afterAll(async () => { await fixture?.close(); });

async function openDirectory(page: Page) {
  await stubDirectoryCardImages(page, 'https://directory.example');
  await page.goto(fixture.origin);
  const region = page.getByRole('region', { name: '公开内容', exact: true });
  await expect(region).toBeAttached();
  await expect.poll(() => region.getByRole('article').count()).toBeGreaterThan(3);
  await page.evaluate(() => document.fonts.ready);
  // The reveal window animates the same cards: its entry animation must be over
  // before the reorder measurements mean anything.
  await expect.poll(() => page.evaluate(() => (
    Array.from(document.querySelectorAll('.c-directory-masonry__item article'))
      .every((card) => getComputedStyle(card).transform === 'none')
  ))).toBe(true);
  return region;
}

async function sampleClick(page: Page, name: string): Promise<SampleReport> {
  await page.getByRole('button', { name, exact: true }).click();
  // The fixture arms the sample inside the click handler and finishes after 1.5s;
  // wait it out instead of polling, so the measurement is not interleaved with reads.
  await page.waitForTimeout(1_900);
  const sample = await page.evaluate(() => window.__directorySample);
  expect(sample?.label, `Sample for ${name} was not recorded`).toBe(name);
  return sample!;
}

function slowestFrameGap(frames: readonly SampleFrame[]): number {
  return frames.reduce((value, frame, index) => (
    index === 0 ? value : Math.max(value, frame.time - frames[index - 1].time)
  ), 0);
}

/**
 * 移动端视口 + 4× CPU 降速下的目录排序/筛选切换:重排必须由瀑布流动画接管(而不是
 * 瞬间跳到新位置),结束后静止、无重叠、不改写滚动位置,单次交互的阻塞留有余量;
 * 与重排共用同一套帧捕获的滚动路径也不得退化。
 */
test('directory reorder animates the cards and stays within the interaction budget', async ({ page }) => {
  await openDirectory(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

  const report: Record<string, unknown> = {};
  // 这三步都保持同一张网格在挂载中:排序来回切换,以及在随机排序下切换筛选。
  for (const control of ['sort-latest', 'sort-random', 'filter-toggle']) {
    const sample = await sampleClick(page, control);
    const frames = sample.frames;
    const restFrames = frames.filter((frame) => frame.time > 900);
    const animatedFrames = frames.filter((frame) => frame.itemAnimations > 0).length;
    const restAnimations = Math.max(0, ...restFrames.map((frame) => frame.itemAnimations));
    const maxLongTask = Math.round(Math.max(0, ...sample.longTasks.map((task) => task.duration)));
    report[control] = {
      animatedFrames,
      restAnimations,
      maxLongTask,
      maxFrameGap: Math.round(slowestFrameGap(frames) * 10) / 10,
      commitTotal: sample.commitTotal,
      commitMax: sample.commitMax,
    };
    // 采样在揭示结束、卡片回到静止布局之后点击,因此这里的动画只可能来自本次重排。
    expect(animatedFrames, `${control} did not animate the reorder`).toBeGreaterThan(0);
    expect(restAnimations, `${control} left animations running`).toBe(0);
    expectNoOverlap(frames.at(-1)!.cards);
    expect(frames.every((frame) => Math.abs(frame.scrollY - frames[0].scrollY) < 1)).toBe(true);
    // 4× 降速下的实测峰值为 ~80ms;200ms 是"不得演变成卡顿级长任务"的守护线。
    expect(maxLongTask, `${control} blocked the main thread`).toBeLessThan(200);
  }

  // 滚动的帧间隔与重排共用同一套帧捕获,不得因此退化。
  await page.evaluate(() => {
    window.__directorySample = null;
    const frames: SampleFrame[] = [];
    const start = performance.now();
    const sample = () => {
      const time = performance.now() - start;
      frames.push({ time, scrollY: window.scrollY, itemAnimations: 0, cards: [] });
      if (time < 900) requestAnimationFrame(sample);
      else {
        window.__directorySample = {
          label: 'scroll', frames, longTasks: [], commitTotal: 0, commitMax: 0,
        };
      }
    };
    sample();
  });
  for (let step = 0; step < 8; step += 1) {
    await page.mouse.wheel(0, 200);
    await page.waitForTimeout(60);
  }
  await expect.poll(() => page.evaluate(() => window.__directorySample?.label ?? null)).toBe('scroll');
  const scroll = await page.evaluate(() => window.__directorySample);
  const scrollGap = Math.round(slowestFrameGap(scroll?.frames ?? []) * 10) / 10;
  expect(scrollGap, 'Scrolling regressed with the reorder frame capture').toBeLessThan(250);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  console.log('directory-reorder-report', JSON.stringify({ controls: report, scrollGap }, null, 2));
});

/**
 * 下载量排序需要完整目录的计数,因此它下面切换筛选不是"重排",而是刻意换成等待态再
 * 回来(见 workshop-directory-loading-reveal 的深链时间线)。这条用例钉住该行为:
 * 等待态出现、随后回到网格且布局无重叠。
 */
test('a filter change under the downloads ranking waits for the counts and returns to the grid', async ({ page }) => {
  const region = await openDirectory(page);
  await sampleClick(page, 'sort-downloads');

  await page.getByRole('button', { name: 'filter-toggle', exact: true }).click();
  await expect(page.getByText('正在读取下载量…', { exact: true })).toBeVisible();

  await expect.poll(() => region.getByRole('article').count()).toBeGreaterThan(3);
  await expect(page.getByText('正在读取下载量…', { exact: true })).toHaveCount(0);
  const cards = await region.getByRole('article').evaluateAll((elements) => (
    elements.map((card) => {
      const box = card.getBoundingClientRect();
      return { key: card.querySelector('a')?.getAttribute('href') ?? '', x: box.x, y: box.y, width: box.width, height: box.height };
    })
  ));
  expectNoOverlap(cards);
});
