import { expect, test, type Page } from '@playwright/test';
import { startStaticReactSpa, type StaticReactSpa } from '../apps/workshop/tooling/browser-fixtures/navigation/static-react-spa';

type CardRect = { key: string; x: number; y: number; width: number; height: number };
type Frame = { time: number; cards: CardRect[]; scrollY: number; animations: number; itemAnimations: number };
type Sample = {
  label: string;
  frames: Frame[];
  longTasks: { start: number; duration: number }[];
  mutations: number;
  commits: { phase: string; actualDuration: number }[];
  commitTotal: number;
  commitMax: number;
};
declare global {
  interface Window {
    __directorySample: Sample | null;
    __directorySampleDone: boolean;
  }
}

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

async function openDirectory(page: Page, search = '') {
  await page.route('https://directory.example/card/*.svg', async (route) => {
    const index = Number(new URL(route.request().url()).pathname.split('/').at(-1)?.replace('.svg', ''));
    const height = [300, 600, 500, 720][index % 4];
    const hue = (index * 43) % 360;
    await route.fulfill({
      contentType: 'image/svg+xml',
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="${height}"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="hsl(${hue} 40% 24%)"/><stop offset="1" stop-color="hsl(${hue + 60} 55% 65%)"/></linearGradient></defs><path fill="url(#g)" d="M0 0h400v${height}H0z"/><text x="32" y="${height - 36}" fill="#fff" font-size="56">${index + 1}</text></svg>`,
    });
  });
  await page.goto(`${fixture.origin}${search}`);
  await expect(page.getByRole('region', { name: '公开内容', exact: true })).toBeAttached();
  const region = page.getByRole('region', { name: '公开内容', exact: true });
  await expect.poll(() => region.getByRole('article').count()).toBeGreaterThan(3);
  await page.evaluate(() => document.fonts.ready);
  // The reveal window must be over before geometry sampling: its entry animation
  // is a transform that would be read as card movement.
  await expect.poll(() => page.evaluate(() => (
    Array.from(document.querySelectorAll('.c-directory-masonry__item article'))
      .every((card) => getComputedStyle(card).transform === 'none')
  ))).toBe(true);
  return region;
}

async function sampleClick(page: Page, name: string): Promise<Sample> {
  await page.getByRole('button', { name, exact: true }).click();
  // The fixture arms the sample inside the click handler and finishes after 1.5s;
  // wait it out instead of polling, so the measurement is not interleaved with reads.
  await page.waitForTimeout(1_900);
  const sample = await page.evaluate(() => window.__directorySample);
  expect(sample?.label, `Sample for ${name} was not recorded`).toBe(name);
  return sample!;
}

function slowestFrameGap(frames: readonly Frame[]): number {
  return frames.reduce((value, frame, index) => (
    index === 0 ? value : Math.max(value, frame.time - frames[index - 1].time)
  ), 0);
}

function expectNoOverlap(cards: readonly CardRect[]) {
  for (let index = 0; index < cards.length; index += 1) {
    for (const other of cards.slice(index + 1)) {
      const card = cards[index];
      const overlapsX = Math.min(card.x + card.width, other.x + other.width) - Math.max(card.x, other.x);
      const overlapsY = Math.min(card.y + card.height, other.y + other.height) - Math.max(card.y, other.y);
      expect(overlapsX < 1 || overlapsY < 1, `Overlapping cards: ${card.key}, ${other.key}`).toBe(true);
    }
  }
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
      mutations: sample.mutations,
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
    const frames: Frame[] = [];
    const start = performance.now();
    const sample = () => {
      const time = performance.now() - start;
      frames.push({ time, scrollY: window.scrollY, animations: 0, itemAnimations: 0, cards: [] });
      if (time < 900) requestAnimationFrame(sample);
      else {
        window.__directorySample = {
          label: 'scroll', frames, longTasks: [], mutations: 0, commitTotal: 0, commitMax: 0, commits: [],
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
