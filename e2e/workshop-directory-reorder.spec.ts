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
  if (!sample) throw new Error(`Sample for ${name} was not recorded`);
  expect(sample.label).toBe(name);
  return sample;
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
      frames.push({ time, scrollY: window.scrollY, itemAnimations: 0, cardAnimations: 0, cards: [] });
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
 * 下载量排序需要完整目录的计数,因此它下面切换筛选会先阻断展示。阻断不再是换成
 * 一整行等待文字,而是复用目录自己的加载动画:骨架在、网格隐藏,计数到达后同一次
 * 揭示让网格浮现(见 workshop-directory-downloads-wait-reveal)。
 */
test('a filter change under the downloads ranking keeps the skeleton until the counts arrive', async ({ page }) => {
  const region = await openDirectory(page);
  await sampleClick(page, 'sort-downloads');

  await page.getByRole('button', { name: 'filter-toggle', exact: true }).click();
  await expect(page.getByRole('status')).toBeVisible();
  await expect(region).not.toBeVisible();
  await expect(page.getByText('正在读取下载量…')).toBeAttached();

  await expect.poll(() => region.getByRole('article').count()).toBeGreaterThan(3);
  await expect(region).toBeVisible();
  await expect(page.getByRole('status')).toHaveCount(0);

  // 解除阻断走的是同一次揭示动画(卡片根上的 CSS 上浮),而不是瞬间出现;
  // 隐藏期间不得有重排 FLIP —— 那只会是看不见又白做的补间。
  await expect.poll(() => page.evaluate(() => window.__directorySample !== null)).toBe(true);
  const sample = await page.evaluate(() => window.__directorySample);
  if (!sample) throw new Error('Directory sample is unavailable');
  expect(sample.label).toBe('filter-toggle');
  expect(sample.frames.some((frame) => frame.cardAnimations > 0)).toBe(true);
  const blockedFrames = sample.frames.filter((frame) => (
    frame.cards.length > 0 && frame.cards.every((card) => card.width === 0)
  ));
  expect(blockedFrames.length).toBeGreaterThan(0);
  expect(blockedFrames.every((frame) => frame.itemAnimations === 0)).toBe(true);
  expectNoOverlap(sample.frames.at(-1)!.cards);
});

/**
 * 骨架要预演读者看得见的那一屏:瓦片数由列数与首屏高度算出,而不是一个固定值,
 * 否则高视口下揭示会让首屏凭空长出一排卡片。瓦片数不模仿瀑布流的 overscan
 * (那是屏幕外的滚动缓冲),所以这里断言的是"铺满首屏"这个可观察性质;目录条目比
 * 首屏还少时骨架只铺满条目数(那是内容本身的高度),所以这里用未被筛选的完整目录。
 */
for (const viewport of [{ width: 1440, height: 2_400 }, { width: 2160, height: 3_750 }]) {
  test(`the skeleton fills the first screen while the grid is hidden at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openDirectory(page);

    // 下载量排序要等完整计数:遮罩在这里出现,目录仍是完整的一百多条。
    await page.getByRole('button', { name: 'sort-downloads', exact: true }).click();
    await expect(page.getByRole('status')).toBeVisible();
    await expect(page.getByRole('region', { name: '公开内容', exact: true })).not.toBeVisible();

    const covered = await page.evaluate(() => {
      const tiles = document.querySelector('.c-directory-order__tiles');
      if (!tiles) return null;
      const bounds = tiles.getBoundingClientRect();
      return {
        count: tiles.children.length,
        top: Math.round(bounds.top),
        bottom: Math.round(bounds.bottom),
        innerHeight: window.innerHeight,
      };
    });
    if (!covered) throw new Error('Skeleton tiles are unavailable');
    expect(covered.count).toBeGreaterThan(0);
    expect(
      covered.bottom,
      `skeleton covered ${covered.top}–${covered.bottom} of a ${covered.innerHeight}px screen`,
    ).toBeGreaterThanOrEqual(covered.innerHeight);

    await expect.poll(() => page.getByRole('article').count()).toBeGreaterThan(3);
    await expect(page.getByRole('status')).toHaveCount(0);
  });
}
