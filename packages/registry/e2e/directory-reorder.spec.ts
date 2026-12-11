import { translate } from '@daoyuan/i18n/core';
import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';
import { registryMessages } from '../src/messages/index';
import { expect, test, type Page } from '@playwright/test';
import { compileFixtureStyles, startStaticReactSpa, type StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';
import { tokenLength } from '@daoyuan/config/testing/browser-geometry';
import type {
  SampleFrame,
  SampleReport,
} from './fixtures/directory-interaction/instrumentation';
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
  await expect(region).toBeAttached();
  await expect(region.getByRole('article').first()).toBeVisible();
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
  expect(sample.label).toBe(name);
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

/** At 4x slowdown the first 200 ms budget was set against a development-React
 * peak of about 80 ms on a fast workstation; on a 4-core cloud VM the same commit
 * peaked at 255–488 ms. With production React, peaks there were 96–249 ms. The
 * 300 ms guard prevents long blocking tasks; it is not a comparative benchmark. */
const LONG_TASK_BUDGET_MS = 300;

function slowestFrameGap(frames: readonly SampleFrame[]): number {
  return frames.reduce((value, frame, index) => (
    index === 0 ? value : Math.max(value, frame.time - frames[index - 1].time)
  ), 0);
}

/**
 * At a mobile viewport and 4x CPU slowdown, sort/filter changes animate into
 * stable nonoverlapping masonry positions without moving the scroll position
 * or causing long blocking tasks. Shared frame capture must not impair scrolling.
 */
test('directory reorder animates the cards and stays within the interaction budget', { tag: '@performance-budget' }, async ({ page }) => {
  await openDirectory(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

  const report: Record<string, unknown> = {};
  // Keep the grid mounted while switching sort order and filtering the random order.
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
    // Click after reveal settles so sampled animation comes only from this reorder.
    expect(animatedFrames, `${control} did not animate the reorder`).toBeGreaterThan(0);
    expect(restAnimations, `${control} left animations running`).toBe(0);
    expectNoOverlap(frames.at(-1)!.cards);
    expect(frames.every((frame) => Math.abs(frame.scrollY - frames[0].scrollY) < 1)).toBe(true);
    expect(maxLongTask, `${control} blocked the main thread`).toBeLessThan(LONG_TASK_BUDGET_MS);
  }

  // Shared frame capture must not worsen scroll frame intervals.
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
    // Let the scroll paint before the next notch, as a reader's wheel does.
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  }
  await expect.poll(() => page.evaluate(() => window.__directorySample?.label ?? null)).toBe('scroll');
  const scroll = await page.evaluate(() => window.__directorySample);
  const scrollGap = Math.round(slowestFrameGap(scroll?.frames ?? []) * 10) / 10;
  expect(scrollGap, 'Scrolling regressed with the reorder frame capture').toBeLessThan(250);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  console.log('directory-reorder-report', JSON.stringify({ controls: report, scrollGap }, null, 2));
});

test('mobile icon segments use the shared control height', async ({ page }) => {
  await openDirectory(page, '/?small');
  const sortControl = page.locator('.c-directory-sort--mobile');
  const box = await sortControl.boundingBox();
  expect(box).not.toBeNull();
  expect(Math.abs(box!.height - await tokenLength(page, '--navigation-control-size-mobile'))).toBeLessThanOrEqual(0.5);
});

test('filtering a download ranking reuses known counts without hiding the grid', async ({ page }) => {
  const region = await openDirectory(page);
  await sampleClick(page, 'sort-downloads');

  const sample = await sampleClick(page, 'filter-toggle');
  await expect(region).toBeVisible();
  await expect(page.getByRole('status')).toHaveCount(0);
  expect(sample.frames.every((frame) => frame.cards.some((card) => card.width > 0))).toBe(true);
  expectNoOverlap(sample.frames.at(-1)!.cards);
});

/** Real first-screen coverage must survive a resize while counts are pending. */
test('the skeleton covers the viewport after a resize while download counts are pending', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const region = await openDirectory(page, '/?holdCounts');
  await page.getByRole('button', { name: 'sort-downloads', exact: true }).click();
  await expect(page.getByRole('status')).toBeVisible();
  await expect(region).not.toBeVisible();

  await page.setViewportSize({ width: 2160, height: 3750 });
  await expect.poll(() => page.getByRole('status').evaluate(
    (status) => status.getBoundingClientRect().bottom,
  )).toBeGreaterThanOrEqual(3750);

  await expect(region).toBeVisible();
  await expect(page.getByRole('status')).toHaveCount(0);
});

test('a small directory does not grow a full screen of placeholders while waiting', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 2400 });
  const region = await openDirectory(page, '/?holdCounts&small');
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

  await expect(region).toBeVisible();
  await expect(region.getByRole('article')).toHaveCount(4);
  await expect(status).toHaveCount(0);
});
