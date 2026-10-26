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

async function openDirectory(page: Page, query = '') {
  await stubDirectoryCardImages(page, 'https://directory.example');
  await page.goto(`${fixture.origin}${query}`);
  const region = page.getByRole('region', { name: "Public content", exact: true });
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
  await page.getByRole('button', { name, exact: true }).click();
  // The fixture arms the sample inside the click handler and finishes after 1.5s;
  // wait it out instead of polling, so the measurement is not interleaved with reads.
  await page.waitForTimeout(1_900);
  const sample = await page.evaluate(() => window.__directorySample);
  if (!sample) throw new Error(`Sample for ${name} was not recorded`);
  expect(sample.label).toBe(name);
  return sample;
}

test('compiled directory list rows update while scrolling', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1000, height: 700 });
  const region = await openDirectory(page, '/?layout=list');
  const cards = region.getByRole('article');
  // A later count response also changes the card props, which can hide stale virtual rows.
  await expect(cards.first().getByLabel(/^Downloads: /)).toBeVisible();
  const initialName = await cards.first().getByRole('heading').innerText();

  await page.evaluate(() => window.scrollTo({ top: 6000, behavior: 'instant' }));

  await expect(region.getByRole('heading', { name: initialName, exact: true })).not.toBeAttached();
  const visibleNames = () => cards.getByRole('heading').evaluateAll((elements) => elements
    .filter((element) => {
      const bounds = element.getBoundingClientRect();
      return bounds.bottom > 0 && bounds.top < window.innerHeight;
    })
    .map((element) => element.textContent));
  await expect.poll(visibleNames).not.toEqual([]);
  expect(await cards.count()).toBeLessThan(120);
});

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
test('directory reorder animates the cards and stays within the interaction budget', async ({ page }) => {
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
    // The measured peak at 4x slowdown is about 80 ms; 200 ms guards against long blocking tasks.
    expect(maxLongTask, `${control} blocked the main thread`).toBeLessThan(200);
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
 * Download sorting needs counts for the entire directory before filtered results
 * display. Keep the directory skeleton and hide the grid while counts load,
 * then reveal the grid through the existing animation.
 */
test('a filter change under the downloads ranking keeps the skeleton until the counts arrive', async ({ page }) => {
  const region = await openDirectory(page);
  await sampleClick(page, 'sort-downloads');

  await page.getByRole('button', { name: 'filter-toggle', exact: true }).click();
  await expect(page.getByRole('status')).toBeVisible();
  await expect(region).not.toBeVisible();

  await expect.poll(() => region.getByRole('article').count()).toBeGreaterThan(3);
  await expect(region).toBeVisible();
  await expect(page.getByRole('status')).toHaveCount(0);

  // Unblocking uses the existing card reveal animation. Do not run invisible
  // reorder FLIP transitions while the grid is hidden.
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
