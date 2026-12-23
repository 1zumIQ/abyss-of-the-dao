import { translate } from '@daoyuan/i18n/core';
import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';
import { registryMessages } from '../src/messages/index';
import { expect, test, type Page } from '@playwright/test';
import { compileFixtureStyles, startStaticReactSpa, type StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';
import { startBrowserResourceProbe, writeBenchmark, type BenchmarkMetric } from '@daoyuan/config/testing/benchmark';
import { tokenLength } from '@daoyuan/config/testing/browser-geometry';
import type { SampleReport } from './fixtures/directory-interaction/instrumentation';
import { expectNoOverlap, stubDirectoryCardImages } from './fixtures/directory-cards';

const publicContent = translate(registryMessages, 'en', 'public_content');

let fixture: StaticReactSpa;
test.use({ isMobile: false, hasTouch: false, viewport: { width: 390, height: 844 } });
test.beforeAll(async () => {
  fixture = await startStaticReactSpa({
    directory: new URL('./fixtures/directory-interaction/', import.meta.url),
    conditions: ['cloudflare', 'style'],
    compiledStyles: await compileFixtureStyles(new URL('./styles.css', import.meta.url)),
    // The budgets below are for the React that ships: development React's own
    // checks about doubled the measured long task.
    define: { 'process.env.NODE_ENV': '"production"' },
  });
});
test.afterAll(async () => { await fixture?.close(); });

async function openDirectory(page: Page, query = '') {
  await stubDirectoryCardImages(page, 'https://directory.example');
  await page.goto(`${fixture.origin}${query}`);
  const region = page.getByRole('region', { name: publicContent, exact: true });
  await expect(region.getByRole('article').first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return region;
}

async function sampleClick(page: Page, name: string): Promise<SampleReport> {
  // A newly revealed ranking owns the cards' animation until its entrance ends.
  await expect.poll(() => page.evaluate(() => {
    const cards = document.querySelectorAll('.c-directory-masonry__item article');
    return cards.length > 0 && Array.from(cards).every((card) => card.getAnimations().length === 0);
  })).toBe(true);
  const button = page.getByRole('button', { name, exact: true });
  // Point at the control a frame before pressing it, as a reader does. Otherwise
  // the synthetic move, hover handling and click share one task and the move's
  // cost is charged to the click.
  await button.hover();
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await button.click();
  // The fixture arms the sample inside the click handler and records it when it finishes; check for it
  // only twice a second so reads barely interleave with the measurement.
  await page.waitForFunction((label) => window.__directorySample?.label === label, name, { polling: 500, timeout: 10_000 });
  const sample = await page.evaluate(() => window.__directorySample);
  if (!sample) throw new Error(`Sample for ${name} was not recorded`);
  return sample;
}

test('the thumbnail shows the package type before its single visible version', async ({ page }) => {
  const directory = await openDirectory(page, '/?small');
  const card = directory.getByRole('article').first();
  const typeLabel = translate(releasePresentationMessages, 'en', 'official_dlc');
  const type = card.getByText(typeLabel, { exact: true }).filter({ visible: true });
  const version = card.getByText('v1.0.0', { exact: true }).filter({ visible: true });
  await expect(type.or(version)).toHaveText([typeLabel, 'v1.0.0']);
  await expect(version).toHaveAttribute('title', 'v1.0.0');
});

const controls = ['sort-latest', 'sort-random', 'filter-toggle'] as const;

async function reorder(page: Page, control: string) {
  const cards = page.getByRole('region', { name: publicContent }).getByRole('article');
  const before = await cards.allTextContents();
  const scrollY = await page.evaluate(() => window.scrollY);
  const sample = await sampleClick(page, control);
  expect(sample.frames.some((frame) => frame.itemAnimations > 0), control).toBe(true);
  const final = sample.frames.at(-1)!;
  expect(final.itemAnimations).toBe(0);
  expectNoOverlap(final.cards);
  expect(sample.frames.every((frame) => Math.abs(frame.scrollY - scrollY) < 1)).toBe(true);
  expect(await cards.allTextContents(), control).not.toEqual(before);
  return sample;
}

/** Sample through the last wheel input even if input dispatch itself is slow. */
async function scrollDirectory(page: Page) {
  const recording = await page.evaluateHandle(() => {
    const frames: number[] = [];
    const sample = (time: number) => {
      frames.push(time);
      next = requestAnimationFrame(sample);
    };
    let next = requestAnimationFrame(sample);
    return () => {
      cancelAnimationFrame(next);
      return frames;
    };
  });
  const start = await page.evaluate(() => window.scrollY);
  for (let step = 0; step < 8; step += 1) {
    await page.mouse.wheel(0, 200);
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  }
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(start);
  const frames = await recording.evaluate((stop) => stop());
  expect(frames.length).toBeGreaterThan(1);
  return frames.slice(1).map((time, index) => time - frames[index]);
}

test('directory sort and filter animate into a stable grid without blocking scrolling', async ({ page }) => {
  await openDirectory(page);
  for (const control of controls) await reorder(page, control);
  await scrollDirectory(page);
});

// The same commit measured 80 ms locally and 255–488 ms on a cloud VM under
// 4× slowdown. Keep absolute timings for comparison on the same host.
test('directory reorder and scroll timing', { tag: '@performance-budget' }, async ({ page }) => {
  const resourceProbe = await startBrowserResourceProbe(page);
  await openDirectory(page, '/?benchmark');
  expect(await page.evaluate(() => PerformanceObserver.supportedEntryTypes.includes('longtask'))).toBe(true);
  const cdp = await page.context().newCDPSession(page);
  const throttle = 4;
  const metrics: BenchmarkMetric[] = [];
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  try {
    for (const control of controls) {
      const sample = await reorder(page, control);
      // A supported observer can legitimately record no task longer than 50 ms.
      const durations = sample.longTasks.map((task) => task.duration);
      for (const value of durations.length ? durations : [0]) {
        metrics.push({ name: `${control}-long-task`, unit: 'ms', value, targetMs: 300, throttle });
      }
      console.log(control, { longTasks: sample.longTasks, commitTotal: sample.commitTotal, commitMax: sample.commitMax });
    }
    for (const value of await scrollDirectory(page)) {
      metrics.push({ name: 'scroll-frame-gap', unit: 'ms', value, targetMs: 250, throttle });
    }
  } finally {
    await cdp.detach();
  }
  await writeBenchmark(page, 'registry-directory', metrics, await resourceProbe.stop());
});

test('mobile icon segments use the shared control height', async ({ page }) => {
  await openDirectory(page, '/?small');
  const sortControl = page.locator('.c-directory-sort--mobile');
  const box = await sortControl.boundingBox();
  expect(Math.abs(box!.height - await tokenLength(page, '--navigation-control-size-mobile'))).toBeLessThanOrEqual(0.5);
});

for (const viewport of [{ width: 1440, height: 900 }, { width: 700, height: 900 }]) {
  test(`a blocked download ranking holds its recovery inside the sort capsule at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const region = await openDirectory(page, '/?small&counts=fail');
    const capsule = page.locator('.c-directory-sort--desktop');
    const settled = (await capsule.boundingBox())!;
    await page.getByRole('button', { name: 'sort-downloads', exact: true }).click();
    await page.evaluate(() => window.releaseDownloadCounts());

    const retry = page.getByRole('button', { name: translate(registryMessages, 'en', 'retry_download_counts'), exact: true });
    await expect(retry).toBeVisible();
    await expect(page.getByRole('tooltip')).toHaveCount(1);
    await expect(region.getByRole('article')).toHaveCount(4);
    await capsule.evaluate((element) => Promise.all(element.getAnimations({ subtree: true })
      .filter((animation) => animation instanceof CSSTransition).map((animation) => animation.finished)));
    const track = (await capsule.boundingBox())!;
    const action = (await retry.boundingBox())!;
    // The capsule grows sideways only, and the whole action stays inside it.
    expect(Math.abs(track.height - settled.height)).toBeLessThanOrEqual(0.5);
    expect(action.x).toBeGreaterThan(track.x);
    expect(action.x + action.width).toBeLessThanOrEqual(track.x + track.width);
    expect(track.x + track.width).toBeLessThanOrEqual(viewport.width);

    await page.evaluate(() => window.restoreDownloadCounts());
    await retry.click();
    await expect(retry).toHaveCount(0);
    await expect.poll(async () => Math.abs((await capsule.boundingBox())!.width - settled.width)).toBeLessThanOrEqual(0.5);
  });
}

test('filtering a download ranking reuses known counts without hiding the grid', async ({ page }) => {
  const region = await openDirectory(page);
  await page.getByRole('button', { name: 'sort-downloads', exact: true }).click();
  await expect(page.getByRole('status')).toBeVisible();
  await page.evaluate(() => window.releaseDownloadCounts());
  await expect(region).toBeVisible();

  const sample = await sampleClick(page, 'filter-toggle');
  await expect(region).toBeVisible();
  await expect(page.getByRole('status')).toHaveCount(0);
  expect(sample.frames.every((frame) => frame.cards.some((card) => card.width > 0))).toBe(true);
  expectNoOverlap(sample.frames.at(-1)!.cards);
});

/** Real first-screen coverage must survive a resize while counts are pending. */
test('the skeleton covers the viewport after a resize while download counts are pending', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const region = await openDirectory(page);
  await page.getByRole('button', { name: 'sort-downloads', exact: true }).click();
  await expect(page.getByRole('status')).toBeVisible();
  await expect(region).not.toBeVisible();

  await page.setViewportSize({ width: 2160, height: 3750 });
  await expect.poll(() => page.getByRole('status').evaluate(
    (status) => status.getBoundingClientRect().bottom,
  )).toBeGreaterThanOrEqual(3750);

  await page.evaluate(() => window.releaseDownloadCounts());
  await expect(region).toBeVisible();
  await expect(page.getByRole('status')).toHaveCount(0);
});

test('a small directory does not grow a full screen of placeholders while waiting', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 2400 });
  const region = await openDirectory(page, '/?small');
  await expect(region.getByRole('article')).toHaveCount(4);
  const readyHeight = await region.evaluate((element) => element.getBoundingClientRect().height);

  await page.getByRole('button', { name: 'sort-downloads', exact: true }).click();
  const status = page.getByRole('status');
  await expect(status).toBeVisible();
  await expect(region).not.toBeVisible();
  const waitingHeight = await status.evaluate((element) => element.getBoundingClientRect().height);
  // A small result remains content-sized rather than filling a 2400px viewport.
  expect(waitingHeight).toBeLessThan(readyHeight * 2);
  expect(waitingHeight).toBeLessThan(2400 / 2);

  await page.evaluate(() => window.releaseDownloadCounts());
  await expect(region).toBeVisible();
  await expect(region.getByRole('article')).toHaveCount(4);
  await expect(status).toHaveCount(0);
});
