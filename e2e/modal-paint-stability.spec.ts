import sharp from 'sharp';
import { SHARE_MODAL_PENDING_TARGET_STORAGE_KEY } from '@daoyuan/sharing/domain';
import {
  classifyGalleryExposure,
  classifyStableSurfaceHole,
  colorDistance,
  eligiblePixelCount,
  evaluateDetectionCoverage,
  galleryCandidateIndexes,
  stableSurfaceCandidateIndexes,
  type PixelFrame,
} from './android/modal-display-analysis';
import {
  expect,
  test,
  type CDPSession,
  type Locator,
  type Page,
  type Route,
  type TestInfo,
} from '@playwright/test';
import { startBrowserResourceProbe, writeBenchmark, type BenchmarkMetric } from '@daoyuan/config/testing/benchmark';
import { serveEmptyWeeklyRankings } from './fixtures/weekly-rankings';
import { catalogAssetOrigin } from './fixtures/catalog-asset-origin-address';
import { nextFrames, waitForSettledPage } from './fixtures/settle';
import { modalMessages } from '@daoyuan/modal/messages';
import { translate } from '@daoyuan/i18n/core';
import { wikiGallery, wikiGalleryState } from './fixtures/app-copy';

type Box = NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>;

type RawFrame = PixelFrame & {
  data: Buffer;
};

type GalleryVisibilitySample = {
  timestamp: number;
  visibleLinks: number;
};

type TimedPaintFrame = {
  data: Buffer;
  timestamp: number;
};

type ViewportSize = {
  width: number;
  height: number;
};

const TARGET_NAME = '李铭';
const OPENING_TARGET_NAME = '长孙镜华';
const NO_METADATA_TARGET_NAME = '烬璃';
const NO_METADATA_TARGET_PATH = '/v53/characters/%E7%83%AC%E7%92%83';
const NO_METADATA_BACKGROUND_PATH = '/v52';
const OPENING_GALLERY_SEED = 173_780;
const TARGET_GALLERY_SEED = 47;
const MOBILE_VIEWPORT = { width: 390, height: 844 };
const DESKTOP_VIEWPORT = { width: 1_280, height: 800 };
const STABLE_PORTRAIT_FINAL_MATCH_RATIO = 0.65;
const STABLE_PORTRAIT_TARGET_FEATURE_RATIO = 0.75;
const MAX_CONNECTED_PAINT_ANOMALY_BLOCKS = 5;
const MAX_GALLERY_PAINT_MATCH_RATIO = 0.08;
const MIN_GALLERY_REFERENCE_DISTANCE = 32;

function responseGate() {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  return { pending, release };
}

async function configureGalleryDocument(
  page: Page,
  seed = OPENING_GALLERY_SEED,
  viewport = MOBILE_VIEWPORT,
) {
  await page.setViewportSize(viewport);
  await page.addInitScript((seed) => {
    localStorage.setItem('daoyuan-theme', 'light');
    Object.defineProperty(document, Symbol.for('daoyuan.document.shuffle-seed'), {
      configurable: false,
      enumerable: false,
      value: seed,
      writable: false,
    });
  }, seed);
}

async function navigateToGallery(
  page: Page,
  { waitUntil = 'load' }: { waitUntil?: 'domcontentloaded' | 'load' } = {},
) {
  await page.goto('/v53', { waitUntil });
  const searchButton = page.getByRole('button', { name: wikiGallery('searchCharacters') });
  const searchbox = page.getByRole('searchbox', { name: wikiGallery('searchCharacters') });
  await searchButton.or(searchbox).first().waitFor({ state: 'visible' });
  return { searchButton, searchbox };
}

async function openingGalleryCharacterLink(
  page: Page,
  { decodeImages = true }: { decodeImages?: boolean } = {},
) {
  const galleryLinks = page.getByRole('link', { name: /^View .+ details$/u });
  await expect(galleryLinks.first()).toBeVisible();
  expect(await galleryLinks.count()).toBeGreaterThan(2);

  const link = page.getByRole('link', {
    name: wikiGalleryState('viewCharacterDetails', { p0: OPENING_TARGET_NAME }),
  });
  await expect(link).toBeVisible();

  if (decodeImages) {
    // Re-read the virtualized viewport instead of retaining nodes that can be
    // removed before their load event, or waiting for offscreen lazy images.
    await expect.poll(() => page.locator('img:visible').evaluateAll(async (images) => {
      const visibleImages = images.filter((image) => {
        const rect = image.getBoundingClientRect();
        return rect.bottom > 0 && rect.top < window.innerHeight
          && rect.right > 0 && rect.left < window.innerWidth;
      }) as HTMLImageElement[];
      if (visibleImages.some((image) => !image.complete)) return false;
      await Promise.all(visibleImages.map((image) => image.decode().catch(() => undefined)));
      return true;
    })).toBe(true);
  }

  return { link, name: OPENING_TARGET_NAME };
}

async function targetCharacterLink(page: Page) {
  await configureGalleryDocument(page, TARGET_GALLERY_SEED);
  await navigateToGallery(page);

  const link = page
    .getByTestId(`character-card-${TARGET_NAME}`)
    .getByRole('link', { name: wikiGalleryState('viewCharacterDetails', { p0: TARGET_NAME }) });
  await expect(link).toBeVisible({ timeout: 20_000 });
  return link;
}

function tapPreviewPainted(dialog: Locator) {
  return () => dialog.getByTestId('modal-portrait-preview').evaluateAll((elements) => (
    elements.some((element) => element.checkVisibility({ opacityProperty: true }))
  ));
}

async function waitForTapPreviewToSettle(dialog: Locator) {
  const isPainted = tapPreviewPainted(dialog);
  await expect.poll(isPainted, { timeout: 1_500 }).toBe(true);
  await expect.poll(isPainted, { timeout: 3_000 }).toBe(false);
}

async function decodeFrame(data: Buffer): Promise<RawFrame> {
  const decoded = await sharp(data)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return {
    data: decoded.data,
    width: decoded.info.width,
    height: decoded.info.height,
    channels: decoded.info.channels,
  };
}

/** A frame can still arrive while the screencast stops; it then needs no acknowledgement. */
function acknowledgeFrame(session: CDPSession, sessionId: number): void {
  void session.send('Page.screencastFrameAck', { sessionId }).catch(() => undefined);
}

async function captureCurrentFrame(session: CDPSession): Promise<Buffer> {
  let resolveFrame!: (frame: Buffer) => void;
  const frame = new Promise<Buffer>((resolve) => {
    resolveFrame = resolve;
  });
  let settled = false;
  const onFrame = (event: { data: string; sessionId: number }) => {
    acknowledgeFrame(session, event.sessionId);
    if (settled) return;
    settled = true;
    resolveFrame(Buffer.from(event.data, 'base64'));
  };

  session.on('Page.screencastFrame', onFrame);
  await session.send('Page.startScreencast', {
    format: 'png',
    everyNthFrame: 1,
  });
  try {
    return await frame;
  } finally {
    await session.send('Page.stopScreencast');
    session.off('Page.screencastFrame', onFrame);
  }
}

async function captureDimmedGalleryFrame(
  page: Page,
  session: CDPSession,
  dialog: Locator,
) {
  await dialog.evaluate(() => {
    const style = document.createElement('style');
    style.id = 'daoyuan-e2e-dimmed-gallery-reference';
    style.textContent = `
      .l-modal-backdrop--layered > .l-modal-wrapper {
        visibility: hidden !important;
      }
    `;
    document.head.append(style);
  });
  try {
    await page.evaluate(() => new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }));
    const screenshot = await session.send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
    });
    return Buffer.from(screenshot.data, 'base64');
  } finally {
    await page.evaluate(() => {
      document.getElementById('daoyuan-e2e-dimmed-gallery-reference')?.remove();
    });
    await page.evaluate(() => new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }));
  }
}

async function startGalleryVisibilityProbe(page: Page) {
  await page.evaluate(() => {
    const probeKey = '__daoyuanGalleryVisibilityProbe';
    const samples: GalleryVisibilitySample[] = [];
    let frame = 0;
    let stopped = false;

    const sample = () => {
      const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[aria-label]'))
        .filter((link) => /^View .+ details$/u.test(link.getAttribute('aria-label') ?? ''));
      const visibleLinks = links.filter((link) => link.checkVisibility()).length;
      const previous = samples.at(-1);
      if (!previous || previous.visibleLinks !== visibleLinks) {
        samples.push({ timestamp: performance.now(), visibleLinks });
      }
    };
    const tick = () => {
      sample();
      if (!stopped) frame = window.requestAnimationFrame(tick);
    };
    const observer = new MutationObserver(sample);
    observer.observe(document.body, {
      attributes: true,
      childList: true,
      subtree: true,
    });
    tick();

    Reflect.set(window, probeKey, {
      stop() {
        stopped = true;
        window.cancelAnimationFrame(frame);
        observer.disconnect();
        sample();
        return samples;
      },
    });
  });
}

async function stopGalleryVisibilityProbe(page: Page) {
  return page.evaluate(() => {
    const probe = Reflect.get(window, '__daoyuanGalleryVisibilityProbe') as {
      stop?: () => GalleryVisibilitySample[];
    } | undefined;
    return probe?.stop?.() ?? [];
  });
}

async function capturePaintSequence(
  page: Page,
  session: CDPSession,
  action: () => Promise<void>,
): Promise<Buffer[]> {
  const frames: Buffer[] = [];
  let resolveStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    resolveStarted = resolve;
  });
  const onFrame = (event: { data: string; sessionId: number }) => {
    frames.push(Buffer.from(event.data, 'base64'));
    acknowledgeFrame(session, event.sessionId);
    if (frames.length === 1) resolveStarted();
  };

  session.on('Page.screencastFrame', onFrame);
  await session.send('Page.startScreencast', {
    format: 'png',
    everyNthFrame: 1,
  });
  try {
    await started;
    await action();
    // Keep the recorder alive until the page settles, so compositor frames
    // that arrive after the final semantic state are part of the oracle.
    await waitForSettledPage(page);
  } finally {
    await session.send('Page.stopScreencast');
    session.off('Page.screencastFrame', onFrame);
  }
  return frames;
}

async function captureTimedPaintSequence(
  page: Page,
  session: CDPSession,
  action: () => Promise<void>,
): Promise<{
  actionTimestamp: number;
  frames: TimedPaintFrame[];
}> {
  const frames: TimedPaintFrame[] = [];
  let resolveStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    resolveStarted = resolve;
  });
  const onFrame = (event: {
    data: string;
    metadata?: { timestamp?: number };
    sessionId: number;
  }) => {
    frames.push({
      data: Buffer.from(event.data, 'base64'),
      timestamp: event.metadata?.timestamp ?? Number.NaN,
    });
    acknowledgeFrame(session, event.sessionId);
    if (frames.length === 1) resolveStarted();
  };

  session.on('Page.screencastFrame', onFrame);
  await session.send('Page.startScreencast', {
    format: 'png',
    everyNthFrame: 1,
  });
  try {
    await started;
    // CDP timestamps use epoch seconds. Anchor to the actual input, excluding
    // Playwright's pre-click locator and actionability checks.
    await page.evaluate(() => {
      performance.clearMarks('portrait-input');
      document.addEventListener('pointerdown', (event) => {
        performance.mark('portrait-input', { startTime: event.timeStamp });
      }, { once: true, capture: true });
    });
    await action();
    await waitForSettledPage(page);
    const actionTimestamp = await page.evaluate(() => {
      const [input] = performance.getEntriesByName('portrait-input', 'mark');
      if (!input) throw new Error('Missing portrait input timestamp');
      return (performance.timeOrigin + input.startTime) / 1_000;
    });
    if (frames.some((frame) => !Number.isFinite(frame.timestamp))) {
      throw new Error('Missing screencast frame timestamp');
    }
    return { actionTimestamp, frames: frames.filter((frame) => frame.timestamp >= actionTimestamp) };
  } finally {
    await session.send('Page.stopScreencast');
    session.off('Page.screencastFrame', onFrame);
  }
}

function quantile(values: number[], ratio: number) {
  values.sort((left, right) => left - right);
  return values[Math.min(values.length - 1, Math.floor(values.length * ratio))] ?? 0;
}

function assertCompatibleFrames(frames: readonly RawFrame[]) {
  const [reference] = frames;
  if (!reference) throw new Error('No paint frames were captured');
  for (const frame of frames) {
    expect(frame.width).toBe(reference.width);
    expect(frame.height).toBe(reference.height);
    expect(frame.channels).toBe(reference.channels);
  }
}

async function expectVisibleLoadingPortrait(dialog: Locator) {
  const surface = dialog.getByTestId('modal-loading-portrait');
  await expect(surface).toBeVisible();
  await expect.poll(() => surface.evaluate((element) => element.clientHeight)).toBeGreaterThan(0);
  const bounds = await surface.boundingBox();
  if (!bounds) throw new Error('Missing loading portrait bounds');
  return { bounds, surface };
}

/**
 * The flat skeleton breathes too faintly for a pixel diff to separate it from
 * the stage, so read its motion from the animation timeline, and its coverage
 * from the settled stage it reserves.
 */
async function expectPulsingPlaceholder(placeholder: Locator, dialog: Locator) {
  await expect.poll(() => placeholder.evaluate((element) => element.getAnimations().some((animation) => (
    animation.playState === 'running' && animation.effect?.getTiming().iterations === Infinity
  )))).toBe(true);
  await waitForSettledPage(dialog.page());
  const stage = await dialog.getByTestId('modal-loading-portrait').boundingBox();
  const box = await placeholder.boundingBox();
  if (!stage || !box) throw new Error('Missing placeholder or stage bounds');
  expect(box.x).toBeLessThanOrEqual(stage.x + 1);
  expect(box.y).toBeLessThanOrEqual(stage.y + 1);
  expect(box.x + box.width).toBeGreaterThanOrEqual(stage.x + stage.width - 1);
  expect(box.y + box.height).toBeGreaterThanOrEqual(stage.y + stage.height - 1);
}

async function waitForImageLayers(surface: Locator) {
  await surface.evaluate((element) => Promise.all(
    Array.from(element.querySelectorAll('img'), (image) => image.decode()),
  ));
  await nextFrames(surface.page(), 2);
}

async function measureImagePaintContribution(
  surface: Locator,
  testInfo: TestInfo,
  attachmentName: string,
) {
  const images = surface.locator('img');
  await expect.poll(() => images.evaluateAll((elements) => elements.some((element) => {
    const image = element as HTMLImageElement;
    return image.complete && image.naturalWidth > 0;
  }))).toBe(true);

  const painted = await surface.screenshot({ animations: 'disabled' });
  const paintedRepeat = await surface.screenshot({ animations: 'disabled' });
  const visibility = await images.evaluateAll((elements) => elements.map((element) => ({
    priority: element.style.getPropertyPriority('visibility'),
    value: element.style.getPropertyValue('visibility'),
  })));
  let withoutImages: Buffer;
  try {
    await images.evaluateAll((elements) => {
      for (const element of elements) element.style.setProperty('visibility', 'hidden', 'important');
    });
    await surface.evaluate(() => new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }));
    withoutImages = await surface.screenshot({ animations: 'disabled' });
  } finally {
    await images.evaluateAll((elements, previous) => {
      elements.forEach((element, index) => {
        const style = previous[index];
        if (style?.value) {
          element.style.setProperty('visibility', style.value, style.priority);
        } else {
          element.style.removeProperty('visibility');
        }
      });
    }, visibility);
  }

  const [paintedFrame, repeatedFrame, hiddenFrame] = await Promise.all([
    painted,
    paintedRepeat,
    withoutImages,
  ].map(decodeFrame));
  assertCompatibleFrames([paintedFrame, repeatedFrame, hiddenFrame]);
  const pixelCount = paintedFrame.width * paintedFrame.height;
  const referenceNoise = quantile(
    Array.from({ length: pixelCount }, (_, index) => (
      colorDistance(paintedFrame, repeatedFrame, index)
    )),
    0.99,
  );
  const changedPixelThreshold = Math.max(8, referenceNoise * 2 + 2);
  let changedPixels = 0;
  for (let index = 0; index < pixelCount; index += 1) {
    if (Math.min(
      colorDistance(hiddenFrame, paintedFrame, index),
      colorDistance(hiddenFrame, repeatedFrame, index),
    ) > changedPixelThreshold) {
      changedPixels += 1;
    }
  }
  const contributionRatio = changedPixels / pixelCount;
  await testInfo.attach(`${attachmentName}-metrics`, {
    body: Buffer.from(JSON.stringify({
      changedPixelThreshold,
      contributionRatio,
      referenceNoise,
    }, null, 2)),
    contentType: 'application/json',
  });
  await testInfo.attach(`${attachmentName}-painted`, {
    body: painted,
    contentType: 'image/png',
  });
  await testInfo.attach(`${attachmentName}-without-images`, {
    body: withoutImages,
    contentType: 'image/png',
  });
  return contributionRatio;
}

async function expectResolvedPortraitPaint(
  dialog: Locator,
  name: string,
  loadingBounds: Box,
  testInfo: TestInfo,
  attachmentName: string,
) {
  await expect(dialog).toBeVisible();
  const surface = dialog.getByRole('button', { name: translate(modalMessages, 'en', 'previewLarge', { name }) });
  await expect(surface).toBeVisible();
  const bounds = await surface.boundingBox();
  if (!bounds) throw new Error('Missing resolved portrait bounds');
  intersectBoxes(loadingBounds, bounds);

  const portrait = surface.getByRole('img', { name, exact: true }).first();
  await expect(portrait).toBeVisible();
  await expect.poll(() => portrait.evaluate((element) => (
    element instanceof HTMLImageElement
    && element.complete
    && element.naturalWidth > 0
  ))).toBe(true);
  expect(await measureImagePaintContribution(
    surface,
    testInfo,
    attachmentName,
  )).toBeGreaterThan(0.02);
}

function requestTargetsOpeningPortrait(url: string) {
  try {
    let decoded = url;
    for (let pass = 0; pass < 3; pass += 1) {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    }
    return decoded.includes(OPENING_TARGET_NAME);
  } catch {
    return false;
  }
}

function mapCssBoxToFrame(
  frame: RawFrame,
  bounds: Box,
  viewport: ViewportSize,
): Box {
  if (viewport.width <= 0 || viewport.height <= 0) {
    throw new Error('Missing viewport dimensions for paint analysis');
  }
  const horizontalScale = frame.width / viewport.width;
  const verticalScale = frame.height / viewport.height;
  return {
    x: bounds.x * horizontalScale,
    y: bounds.y * verticalScale,
    width: bounds.width * horizontalScale,
    height: bounds.height * verticalScale,
  };
}

function exteriorPixelIndexes(frame: RawFrame, modalBounds: Box) {
  const left = Math.max(0, Math.floor(modalBounds.x) - 2);
  const top = Math.max(0, Math.floor(modalBounds.y) - 2);
  const right = Math.min(frame.width, Math.ceil(modalBounds.x + modalBounds.width) + 2);
  const bottom = Math.min(frame.height, Math.ceil(modalBounds.y + modalBounds.height) + 2);
  const indexes: number[] = [];

  for (let y = 0; y < frame.height; y += 1) {
    for (let x = 0; x < frame.width; x += 1) {
      if (x < left || x >= right || y < top || y >= bottom) {
        indexes.push(y * frame.width + x);
      }
    }
  }
  return indexes;
}

function intersectBoxes(first: Box, second: Box): Box {
  const x = Math.max(first.x, second.x);
  const y = Math.max(first.y, second.y);
  const right = Math.min(first.x + first.width, second.x + second.width);
  const bottom = Math.min(first.y + first.height, second.y + second.height);
  if (right <= x || bottom <= y) throw new Error('Modal frames do not overlap');
  return { x, y, width: right - x, height: bottom - y };
}

function interiorPixelIndexes(frame: RawFrame, bounds: Box) {
  const left = Math.max(0, Math.ceil(bounds.x) + 4);
  const top = Math.max(0, Math.ceil(bounds.y) + 4);
  const right = Math.min(frame.width, Math.floor(bounds.x + bounds.width) - 4);
  const bottom = Math.min(frame.height, Math.floor(bounds.y + bounds.height) - 4);
  const indexes: number[] = [];
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) indexes.push(y * frame.width + x);
  }
  return indexes;
}

async function attachWorstFrame(
  testInfo: TestInfo,
  name: string,
  frames: readonly Buffer[],
  ratios: readonly number[],
  direction: 'highest' | 'lowest' = 'highest',
) {
  const worstRatio = direction === 'lowest' ? Math.min(...ratios) : Math.max(...ratios);
  const worstIndex = ratios.indexOf(worstRatio);
  await testInfo.attach(`${name}-metrics`, {
    body: Buffer.from(JSON.stringify({ ratios, worstIndex, worstRatio }, null, 2)),
    contentType: 'application/json',
  });
  if (frames[worstIndex]) {
    await testInfo.attach(`${name}-worst-frame`, {
      body: frames[worstIndex],
      contentType: 'image/png',
    });
  }
}

function firstStablePortraitSample(
  finalMatchRatios: readonly number[],
  targetFeatureRatios: readonly number[],
  consecutiveSamples: number,
) {
  for (
    let index = 0;
    index <= finalMatchRatios.length - consecutiveSamples;
    index += 1
  ) {
    const stable = finalMatchRatios
      .slice(index, index + consecutiveSamples)
      .every((finalMatchRatio, offset) => (
        finalMatchRatio >= STABLE_PORTRAIT_FINAL_MATCH_RATIO
        && targetFeatureRatios[index + offset]! >= STABLE_PORTRAIT_TARGET_FEATURE_RATIO
      ));
    if (stable) return index;
  }
  return -1;
}

async function measurePresentedPortraitSwitch(
  page: Page,
  session: CDPSession,
  dialog: Locator,
  target: Locator,
) {
  const visiblePortrait = dialog.getByRole('img', { name: TARGET_NAME });
  const initialPortraitBounds = await visiblePortrait.boundingBox();
  if (!initialPortraitBounds) throw new Error('Missing initial portrait image bounds');
  const initialReference = await captureCurrentFrame(session);
  const recording = await captureTimedPaintSequence(page, session, async () => {
    await target.click();
    await expect(target).toHaveAttribute('aria-pressed', 'true');
    // Record until the selected portrait's pixels have arrived, however long
    // the image server takes; stability is measured from the frames, not this wait.
    await expect.poll(() => visiblePortrait.evaluateAll((images) => images.every((image) => (
      image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0
    )))).toBe(true);
  });
  // Build the endpoint reference only after the delayed tap preview has faded
  // out; the recording above already ran until the page settled.
  await expect.poll(tapPreviewPainted(dialog), { timeout: 3_000 }).toBe(false);
  const finalPortraitBounds = await visiblePortrait.boundingBox();
  if (!finalPortraitBounds) throw new Error('Missing final portrait image bounds');
  const finalReference = await captureCurrentFrame(session);

  const decoded = await Promise.all([
    initialReference,
    finalReference,
    ...recording.frames.map((frame) => frame.data),
  ].map(decodeFrame));
  assertCompatibleFrames(decoded);
  const [initial, final, ...sequence] = decoded;
  const viewport = page.viewportSize();
  if (!viewport) throw new Error('Missing viewport for portrait paint analysis');
  const portraitInterior = interiorPixelIndexes(
    initial!,
    mapCssBoxToFrame(
      initial!,
      intersectBoxes(initialPortraitBounds, finalPortraitBounds),
      viewport,
    ),
  );
  const discriminatingPixels = portraitInterior.filter((index) => (
    colorDistance(initial!, final!, index) >= 48
  ));
  const finalMatchRatios = sequence.map((frame) => {
    const matchingPixels = discriminatingPixels.filter((index) => (
      colorDistance(frame, final!, index) <= 18
    )).length;
    return matchingPixels / discriminatingPixels.length;
  });
  const targetFeatureRatios = sequence.map((frame) => {
    const targetPixels = discriminatingPixels.filter((index) => (
      colorDistance(frame, final!, index) + 8
        < colorDistance(frame, initial!, index)
    )).length;
    return targetPixels / discriminatingPixels.length;
  });
  const firstTargetIndex = targetFeatureRatios.findIndex((ratio) => ratio >= 0.12);
  // A decoded backing is intentionally valid during the main animation, so
  // stability requires both target dominance and a substantial match to the
  // final full-resolution reference instead of byte-near identity alone.
  const stableIndex = firstStablePortraitSample(
    finalMatchRatios,
    targetFeatureRatios,
    3,
  );
  const timestamps = recording.frames.map((frame) => frame.timestamp);
  const firstTargetMs = firstTargetIndex < 0
    ? null
    : (timestamps[firstTargetIndex]! - recording.actionTimestamp) * 1_000;
  const stableMs = stableIndex < 0
    ? null
    : (timestamps[stableIndex]! - recording.actionTimestamp) * 1_000;
  // Include the input-to-first-frame gap even when only one frame was presented.
  const activeTimestamps = [recording.actionTimestamp, ...timestamps.slice(0, stableIndex < 0 ? undefined : stableIndex + 1)];
  const frameGaps = activeTimestamps
    .slice(1)
    .map((timestamp, index) => (timestamp - activeTimestamps[index]!) * 1_000);

  return {
    firstTargetMs,
    stableMs,
    frameGaps,
    maxFrameGapMs: Math.max(0, ...frameGaps),
    discriminatingPixelRatio: discriminatingPixels.length / portraitInterior.length,
    targetFeatureRatios,
    finalMatchRatios,
    frames: recording.frames.map((frame) => frame.data),
  };
}

test('desktop route modal presents interactive media and restores preview focus', async ({
  page,
}, testInfo) => {
  await configureGalleryDocument(page, OPENING_GALLERY_SEED, DESKTOP_VIEWPORT);
  await navigateToGallery(page);
  const { link, name } = await openingGalleryCharacterLink(page);

  await link.click();
  const dialog = page.getByRole('dialog', { name, exact: true });
  const trigger = dialog.getByRole('button', { name: translate(modalMessages, 'en', 'previewLarge', { name }) });
  await expect(trigger).toBeVisible();
  expect(await measureImagePaintContribution(
    trigger,
    testInfo,
    'desktop-route-resolved-portrait',
  )).toBeGreaterThan(0.02);

  await trigger.click();
  const preview = page.getByRole('dialog', { name: translate(modalMessages, 'en', 'imagePreview', { name }) });
  await expect(preview).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(preview).toHaveCount(0, { timeout: 3_000 });
  await expect(trigger).toBeFocused();
});

test('initial route media handoff does not replay the image reveal', async ({ page }) => {
  await configureGalleryDocument(page);
  await navigateToGallery(page);
  const { link, name } = await openingGalleryCharacterLink(page);
  const session = await page.context().newCDPSession(page);

  try {
    await session.send('Animation.setPlaybackRate', { playbackRate: 0.05 });
    await link.click();
    const dialog = page.getByRole('dialog', { name, exact: true });
    const trigger = dialog.getByRole('button', { name: translate(modalMessages, 'en', 'previewLarge', { name }) });
    await expect(trigger).toBeVisible();
    await waitForImageLayers(trigger);
    expect(await trigger.evaluate((element) => (
      element.getAnimations({ subtree: true }).filter((animation) => (
        animation.playState === 'running' || animation.pending
      )).map((animation) => ({
        name: animation instanceof CSSAnimation ? animation.animationName
          : animation instanceof CSSTransition ? animation.transitionProperty : animation.id,
        target: (animation.effect as KeyframeEffect | null)?.target?.getAttribute('class') ?? null,
      }))
    ))).toEqual([]);
  } finally {
    await session.send('Animation.setPlaybackRate', { playbackRate: 1 });
    await session.detach();
  }
});

test('route modal keeps the Gallery stable through RSC, static assets, and final handoff', async ({
  page,
}, testInfo) => {
  // Both gated responses and the paint samples run with 6x CPU throttling.
  test.setTimeout(90_000);
  // Keep an unrelated rankings failure toast out of the measured backdrop.
  await serveEmptyWeeklyRankings(page);
  await configureGalleryDocument(page);
  const routeResponse = responseGate();
  const characterAssetResponse = responseGate();
  let routeRequestStarted = false;
  let characterAssetRequestsStarted = 0;
  let linksAssetRequestsStarted = 0;
  await page.route('**/v53/characters/**', async (route) => {
    const url = new URL(route.request().url());
    // The modal's RSC travels on the `/modal/**` transport; the address bar keeps the canonical path.
    const isOpeningTarget = decodeURIComponent(url.pathname)
      === `/modal/v53/characters/${OPENING_TARGET_NAME}`;
    if (!isOpeningTarget || !url.searchParams.has('_rsc')) {
      await route.continue();
      return;
    }
    routeRequestStarted = true;
    await routeResponse.pending;
    await route.continue();
  });
  // A character asset is named by its digest; the links asset pins the Dataset manifest it comes from.
  const v53CharacterAsset = /^\/api\/v1\/catalog\/modal\/builtin-characters\/v53\//u;
  const v53LinksAsset = /^\/api\/v1\/catalog\/modal\/links\/[a-f0-9]{64}\/v53\./u;
  await page.route('**/api/v1/catalog/modal/**', async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (v53CharacterAsset.test(pathname)) {
      characterAssetRequestsStarted += 1;
      await characterAssetResponse.pending;
    } else if (v53LinksAsset.test(pathname)) {
      linksAssetRequestsStarted += 1;
    }
    await route.continue();
  });
  const linksAssetResponseFinished = page.waitForResponse((response) => (
    v53LinksAsset.test(new URL(response.url()).pathname)
  ));
  await navigateToGallery(page);
  const { link, name } = await openingGalleryCharacterLink(page);

  let session: CDPSession | undefined;
  let galleryVisibilitySamples: GalleryVisibilitySample[] = [];
  try {
    session = await page.context().newCDPSession(page);
    await session.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    await startGalleryVisibilityProbe(page);
    await link.click();
    const loadingDialog = page
      .getByRole('dialog')
      .and(page.locator('[aria-busy="true"]'));
    await expect(loadingDialog).toBeVisible();
    const {
      bounds: loadingPortraitBounds,
      surface: loadingPortrait,
    } = await expectVisibleLoadingPortrait(loadingDialog);
    expect(await measureImagePaintContribution(
      loadingPortrait,
      testInfo,
      'route-loading-handoff',
    )).toBeGreaterThan(0.02);
    await expect.poll(() => routeRequestStarted).toBe(true);
    const cancelOpening = loadingDialog.getByRole('button');
    await cancelOpening.focus();
    await waitForSettledPage(page);

    const optimisticBounds = await loadingDialog.boundingBox();
    if (!optimisticBounds) throw new Error('Missing optimistic modal bounds');
    const optimisticReference = await captureCurrentFrame(session);
    await nextFrames(page, 5);
    const optimisticNoiseReference = await captureCurrentFrame(session);

    const assetHandoffFrames = await capturePaintSequence(page, session, async () => {
      routeResponse.release();
      await expect.poll(() => characterAssetRequestsStarted).toBeGreaterThan(0);
      await expect.poll(() => linksAssetRequestsStarted).toBeGreaterThan(0);
      await linksAssetResponseFinished;
      await expect(loadingDialog).toBeVisible();
      await waitForSettledPage(page);
      await expect(cancelOpening).toBeFocused();
    });

    const assetPendingBounds = await loadingDialog.boundingBox();
    if (!assetPendingBounds) throw new Error('Missing static asset pending modal bounds');
    const assetPendingReference = await captureCurrentFrame(session);
    const galleryVisibleWhilePending = await page
      .getByRole('link', { name: /^View .+ details$/u })
      .first()
      .isVisible();
    const resolvedDialog = page.getByRole('dialog', { name, exact: true });
    const finalHandoffFrames = await capturePaintSequence(page, session, async () => {
      characterAssetResponse.release();
      await expect(resolvedDialog).toBeVisible();
      await expect(resolvedDialog.getByRole('img', { name })).toBeVisible();
      await expect(loadingDialog).toHaveCount(0);
    });
    await expectResolvedPortraitPaint(
      resolvedDialog,
      name,
      loadingPortraitBounds,
      testInfo,
      'route-resolved-handoff',
    );
    const finalBounds = await resolvedDialog.boundingBox();
    if (!finalBounds) throw new Error('Missing resolved modal bounds');
    const finalReference = await captureCurrentFrame(session);
    galleryVisibilitySamples = await stopGalleryVisibilityProbe(page);

    const decoded = await Promise.all([
      optimisticReference,
      optimisticNoiseReference,
      assetPendingReference,
      finalReference,
      ...assetHandoffFrames,
      ...finalHandoffFrames,
    ].map(decodeFrame));
    assertCompatibleFrames(decoded);
    const [optimistic, optimisticNoise, assetPending, final] = decoded;
    const assetHandoffSequence = decoded.slice(4, 4 + assetHandoffFrames.length);
    const finalHandoffSequence = decoded.slice(4 + assetHandoffFrames.length);
    const viewport = page.viewportSize();
    if (!viewport) throw new Error('Missing viewport for paint analysis');
    const unionBounds = {
      x: Math.min(optimisticBounds.x, assetPendingBounds.x, finalBounds.x),
      y: Math.min(optimisticBounds.y, assetPendingBounds.y, finalBounds.y),
      width: Math.max(
        optimisticBounds.x + optimisticBounds.width,
        assetPendingBounds.x + assetPendingBounds.width,
        finalBounds.x + finalBounds.width,
      ) - Math.min(optimisticBounds.x, assetPendingBounds.x, finalBounds.x),
      height: Math.max(
        optimisticBounds.y + optimisticBounds.height,
        assetPendingBounds.y + assetPendingBounds.height,
        finalBounds.y + finalBounds.height,
      ) - Math.min(optimisticBounds.y, assetPendingBounds.y, finalBounds.y),
    };
    const exterior = exteriorPixelIndexes(
      optimistic!,
      mapCssBoxToFrame(optimistic!, unionBounds, viewport),
    );
    const referenceNoise = quantile(
      exterior.map((index) => colorDistance(optimistic!, optimisticNoise!, index)),
      0.99,
    );
    const changedPixelThreshold = Math.max(16, referenceNoise * 2 + 4);
    const assetPendingChangedRatio = exterior.filter((index) => (
      Math.min(
        colorDistance(assetPending!, optimistic!, index),
        colorDistance(assetPending!, optimisticNoise!, index),
      ) > changedPixelThreshold
    )).length / exterior.length;
    const assetHandoffUnstableRatios = assetHandoffSequence.map((frame) => {
      const unstablePixels = exterior.filter((index) => (
        Math.min(
          colorDistance(frame, optimistic!, index),
          colorDistance(frame, optimisticNoise!, index),
          colorDistance(frame, assetPending!, index),
        ) > changedPixelThreshold
      )).length;
      return unstablePixels / exterior.length;
    });
    const finalHandoffUnstableRatios = finalHandoffSequence.map((frame) => {
      const unstablePixels = exterior.filter((index) => (
        Math.min(
          colorDistance(frame, optimistic!, index),
          colorDistance(frame, final!, index),
        ) > changedPixelThreshold
      )).length;
      return unstablePixels / exterior.length;
    });

    await testInfo.attach('static-asset-pending-metrics', {
      body: Buffer.from(JSON.stringify({
        characterAssetRequestsStarted,
        linksAssetRequestsStarted,
        galleryVisibleWhilePending,
        galleryVisibilitySamples,
        changedPixelThreshold,
        referenceNoise,
        assetPendingChangedRatio,
      }, null, 2)),
      contentType: 'application/json',
    });
    await testInfo.attach('static-asset-pending-frame', {
      body: assetPendingReference,
      contentType: 'image/png',
    });
    await attachWorstFrame(
      testInfo,
      'route-asset-handoff',
      assetHandoffFrames,
      assetHandoffUnstableRatios,
    );
    await attachWorstFrame(
      testInfo,
      'route-final-handoff',
      finalHandoffFrames,
      finalHandoffUnstableRatios,
    );
    expect(characterAssetRequestsStarted).toBe(1);
    expect(linksAssetRequestsStarted).toBe(1);
    expect(galleryVisibleWhilePending).toBe(true);
    expect(galleryVisibilitySamples.length).toBeGreaterThan(0);
    expect(Math.min(...galleryVisibilitySamples.map((sample) => sample.visibleLinks))).toBeGreaterThan(0);
    expect(assetPendingChangedRatio).toBeLessThan(0.05);
    expect(assetHandoffSequence.length).toBeGreaterThan(2);
    expect(Math.max(...assetHandoffUnstableRatios)).toBeLessThan(0.05);
    expect(finalHandoffSequence.length).toBeGreaterThan(2);
    expect(Math.max(...finalHandoffUnstableRatios)).toBeLessThan(0.08);
  } finally {
    routeResponse.release();
    characterAssetResponse.release();
    if (galleryVisibilitySamples.length === 0) {
      await stopGalleryVisibilityProbe(page).catch(() => undefined);
    }
    await session?.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await session?.detach();
  }
});

test('route modal fills the portrait surface while an opening image has no handoff', async ({
  page,
}, testInfo) => {
  await configureGalleryDocument(page);
  const routeResponse = responseGate();
  const thumbnail = responseGate();
  const original = responseGate();
  let routeRequestStarted = false;
  let targetImageRequests = 0;
  await page.route('**/*', async (route) => {
    const request = route.request();
    if (request.resourceType() !== 'image' || !requestTargetsOpeningPortrait(request.url())) {
      await route.continue();
      return;
    }
    targetImageRequests += 1;
    await (new URL(request.url()).origin === catalogAssetOrigin ? original : thumbnail).pending;
    await route.continue();
  });
  await page.route('**/v53/characters/**', async (route) => {
    const url = new URL(route.request().url());
    // The modal's RSC travels on the `/modal/**` transport; the address bar keeps the canonical path.
    const isOpeningTarget = decodeURIComponent(url.pathname)
      === `/modal/v53/characters/${OPENING_TARGET_NAME}`;
    if (!isOpeningTarget || !url.searchParams.has('_rsc')) {
      await route.continue();
      return;
    }
    routeRequestStarted = true;
    await routeResponse.pending;
    await route.continue();
  });

  try {
    await navigateToGallery(page, { waitUntil: 'domcontentloaded' });
    const { link, name } = await openingGalleryCharacterLink(page, { decodeImages: false });
    await expect.poll(() => targetImageRequests).toBeGreaterThan(0);
    await link.click();
    const loadingDialog = page
      .getByRole('dialog')
      .and(page.locator('[aria-busy="true"]'));
    await expect(loadingDialog).toBeVisible();
    await expect.poll(() => routeRequestStarted).toBe(true);
    const {
      bounds: loadingPortraitBounds,
      surface: loadingPortrait,
    } = await expectVisibleLoadingPortrait(loadingDialog);
    const pendingSkeleton = loadingDialog.getByTestId('modal-loading-portrait-skeleton');
    await expect(pendingSkeleton).toBeVisible();
    await expect.poll(() => pendingSkeleton.evaluate((element) => element.clientHeight))
      .toBeGreaterThan(0);
    await expectPulsingPlaceholder(pendingSkeleton, loadingDialog);

    thumbnail.release();
    expect(await measureImagePaintContribution(
      loadingPortrait,
      testInfo,
      'route-loading-no-handoff-image',
    )).toBeGreaterThan(0.02);

    // The fixture's checkerboard stays visible as the original replaces the thumbnail.
    // Freeze the start of any fade so even a single exposed frame is observable.
    const session = await page.context().newCDPSession(page);
    const contrast = async () => {
      const { channels } = await sharp(await loadingPortrait.screenshot()).stats();
      return channels[0]!.stdev;
    };
    const thumbnailContrast = await contrast();
    try {
      await session.send('Animation.setPlaybackRate', { playbackRate: 0 });
      const loaded = page.waitForResponse((response) => (
        new URL(response.url()).origin === catalogAssetOrigin && requestTargetsOpeningPortrait(response.url())
      ));
      original.release();
      await loaded;
      await waitForImageLayers(loadingPortrait);
      expect(await contrast()).toBeGreaterThan(thumbnailContrast * 0.8);
    } finally {
      await session.send('Animation.setPlaybackRate', { playbackRate: 1 });
      await session.detach();
    }

    routeResponse.release();
    const resolvedDialog = page.getByRole('dialog', { name, exact: true });
    await expect(loadingDialog).toHaveCount(0);
    await expectResolvedPortraitPaint(
      resolvedDialog,
      name,
      loadingPortraitBounds,
      testInfo,
      'route-resolved-no-handoff',
    );
  } finally {
    original.release();
    thumbnail.release();
    routeResponse.release();
  }
});

test('route modal keeps a portrait skeleton for a cross-version target without opening image metadata', async ({
  page,
}, testInfo) => {
  await configureGalleryDocument(page);
  await page.addInitScript(({ key, value }) => {
    sessionStorage.setItem(key, value);
  }, {
    key: SHARE_MODAL_PENDING_TARGET_STORAGE_KEY,
    // Frozen persisted route-path v1 exercises the shipped reader independently.
    value: JSON.stringify({ schemaVersion: 1, data: NO_METADATA_TARGET_PATH }),
  });
  const routeResponse = responseGate();
  let routeRequestStarted = false;
  await page.route('**/characters/**', async (route) => {
    const url = new URL(route.request().url());
    if (!url.searchParams.has('_rsc')) {
      await route.continue();
      return;
    }
    routeRequestStarted = true;
    await routeResponse.pending;
    await route.continue();
  });

  try {
    await page.goto(NO_METADATA_BACKGROUND_PATH);
    const loadingDialog = page
      .getByRole('dialog')
      .and(page.locator('[aria-busy="true"]'));
    await expect(loadingDialog).toBeVisible();
    await expect.poll(() => routeRequestStarted).toBe(true);
    const { bounds: loadingPortraitBounds } = await expectVisibleLoadingPortrait(loadingDialog);
    const skeleton = loadingDialog.getByTestId('modal-loading-portrait-skeleton');
    await expect(skeleton).toBeVisible();
    await expect.poll(() => skeleton.evaluate((element) => element.clientHeight))
      .toBeGreaterThan(0);
    await expectPulsingPlaceholder(skeleton, loadingDialog);

    routeResponse.release();
    const resolvedDialog = page.getByRole('dialog', {
      name: NO_METADATA_TARGET_NAME,
      exact: true,
    });
    await expect(loadingDialog).toHaveCount(0);
    await expectResolvedPortraitPaint(
      resolvedDialog,
      NO_METADATA_TARGET_NAME,
      loadingPortraitBounds,
      testInfo,
      'route-resolved-no-metadata',
    );
  } finally {
    routeResponse.release();
  }
});

test('route modal keeps the portrait fallback visible when opening images fail', async ({
  page,
}, testInfo) => {
  await configureGalleryDocument(page);
  const routeResponse = responseGate();
  let failedImageRequests = 0;
  let loadingFailureFloor = Number.POSITIVE_INFINITY;
  let resolveLoadingImageFailure!: () => void;
  const loadingImageFailure = new Promise<void>((resolve) => {
    resolveLoadingImageFailure = resolve;
  });
  let routeRequestStarted = false;
  const failOpeningImages = async (route: Route) => {
    const request = route.request();
    if (request.resourceType() === 'image' && requestTargetsOpeningPortrait(request.url())) {
      const requestOrdinal = ++failedImageRequests;
      await route.abort('failed');
      if (requestOrdinal > loadingFailureFloor) resolveLoadingImageFailure();
      return;
    }
    await route.continue();
  };
  await page.route('**/*', failOpeningImages);
  await page.route('**/v53/characters/**', async (route) => {
    const url = new URL(route.request().url());
    // The modal's RSC travels on the `/modal/**` transport; the address bar keeps the canonical path.
    const isOpeningTarget = decodeURIComponent(url.pathname)
      === `/modal/v53/characters/${OPENING_TARGET_NAME}`;
    if (!isOpeningTarget || !url.searchParams.has('_rsc')) {
      await route.continue();
      return;
    }
    routeRequestStarted = true;
    await routeResponse.pending;
    await route.continue();
  });

  try {
    await navigateToGallery(page);
    const { link, name } = await openingGalleryCharacterLink(page, { decodeImages: false });
    await expect.poll(() => failedImageRequests).toBeGreaterThan(0);
    loadingFailureFloor = failedImageRequests;
    await link.click();
    const loadingDialog = page
      .getByRole('dialog')
      .and(page.locator('[aria-busy="true"]'));
    await expect(loadingDialog).toBeVisible();
    await expect.poll(() => routeRequestStarted).toBe(true);
    const { bounds: loadingPortraitBounds } = await expectVisibleLoadingPortrait(loadingDialog);
    await loadingImageFailure;
    const failedSkeleton = loadingDialog.getByTestId('modal-loading-portrait-skeleton');
    await failedSkeleton.evaluate(() => new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }));
    await expect(failedSkeleton).toBeVisible();
    await expect.poll(() => failedSkeleton.evaluate((element) => element.clientHeight))
      .toBeGreaterThan(0);
    await expectPulsingPlaceholder(failedSkeleton, loadingDialog);

    await page.unroute('**/*', failOpeningImages);
    routeResponse.release();
    const resolvedDialog = page.getByRole('dialog', { name, exact: true });
    await expect(loadingDialog).toHaveCount(0);
    await expectResolvedPortraitPaint(
      resolvedDialog,
      name,
      loadingPortraitBounds,
      testInfo,
      'route-resolved-after-loading-failure',
    );
  } finally {
    routeResponse.release();
  }
});

test('portrait switching is measured from presented pixels instead of DOM readiness', { tag: '@performance-budget' }, async ({
  page,
}, testInfo) => {
  const resourceProbe = await startBrowserResourceProbe(page);
  const link = await targetCharacterLink(page);
  await link.click();
  const dialog = page.getByRole('dialog', { name: TARGET_NAME, exact: true });
  await expect(dialog).toBeVisible();
  const portraitGroup = dialog.getByRole('group', { name: 'Switch portrait' });
  const firstPortrait = portraitGroup.getByRole('button', { name: "portrait 1" });
  const thirdPortrait = portraitGroup.getByRole('button', { name: "portrait 3" });
  const session = await page.context().newCDPSession(page);

  try {
    const firstPresented = await measurePresentedPortraitSwitch(
      page,
      session,
      dialog,
      thirdPortrait,
    );
    const returning = await measurePresentedPortraitSwitch(
      page,
      session,
      dialog,
      firstPortrait,
    );
    const warm = await measurePresentedPortraitSwitch(
      page,
      session,
      dialog,
      thirdPortrait,
    );
    const withoutFrames = ({ frames: _frames, ...sample }: typeof firstPresented) => sample;
    const samples = {
      firstPresented: withoutFrames(firstPresented),
      returning: withoutFrames(returning),
      warm: withoutFrames(warm),
    };

    await testInfo.attach('presented-portrait-switch-metrics', {
      body: Buffer.from(JSON.stringify(samples, null, 2)),
      contentType: 'application/json',
    });
    await attachWorstFrame(
      testInfo,
      'presented-portrait-first',
      firstPresented.frames,
      firstPresented.finalMatchRatios,
      'lowest',
    );
    await attachWorstFrame(
      testInfo,
      'presented-portrait-warm',
      warm.frames,
      warm.finalMatchRatios,
      'lowest',
    );

    for (const sample of [firstPresented, returning, warm]) {
      expect(sample.discriminatingPixelRatio).toBeGreaterThan(0.2);
      expect(sample.firstTargetMs).not.toBeNull();
      expect(sample.stableMs).not.toBeNull();
    }
    const metrics: BenchmarkMetric[] = [
      { name: 'first-presented-frame-gap', unit: 'ms', value: firstPresented.maxFrameGapMs, targetMs: 100, throttle: 1 },
      { name: 'returning-frame-gap', unit: 'ms', value: returning.maxFrameGapMs, targetMs: 100, throttle: 1 },
      { name: 'warm-first-target', unit: 'ms', value: warm.firstTargetMs!, targetMs: 100, throttle: 1 },
      { name: 'warm-stable', unit: 'ms', value: warm.stableMs!, targetMs: 400, throttle: 1 },
      { name: 'warm-frame-gap', unit: 'ms', value: warm.maxFrameGapMs, targetMs: 50, throttle: 1 },
    ];
    console.log('wiki-presented-portrait-report', JSON.stringify({ metrics }));
    await expect(dialog.getByRole('img', { name: TARGET_NAME })).toBeVisible();
    await writeBenchmark(page, 'wiki-presented-portrait', metrics, await resourceProbe.stop());
  } finally {
    await session.detach();
  }
});

test('portrait paint never restores a Gallery tile inside the dialog', async ({
  page,
}, testInfo) => {
  const link = await targetCharacterLink(page);
  const session = await page.context().newCDPSession(page);
  try {
    await link.click();
    const dialog = page.getByRole('dialog', { name: TARGET_NAME, exact: true });
    await expect(dialog).toBeVisible();
    const galleryReference = await captureDimmedGalleryFrame(page, session, dialog);
    await testInfo.attach('portrait-switch-dimmed-gallery-reference', {
      body: galleryReference,
      contentType: 'image/png',
    });
    const portraitGroup = dialog.getByRole('group', { name: 'Switch portrait' });
    const firstPortrait = portraitGroup.getByRole('button', { name: "portrait 1" });
    const thirdPortrait = portraitGroup.getByRole('button', { name: "portrait 3" });

    // Warm both decoded endpoints so the sequence isolates paint/compositing.
    await thirdPortrait.click();
    await expect(thirdPortrait).toHaveAttribute('aria-pressed', 'true');
    await waitForTapPreviewToSettle(dialog);
    await firstPortrait.click();
    await expect(firstPortrait).toHaveAttribute('aria-pressed', 'true');
    await waitForTapPreviewToSettle(dialog);

    const initialBounds = await dialog.boundingBox();
    if (!initialBounds) throw new Error('Missing initial modal bounds');
    const initialImageBounds = await dialog
      .getByRole('img', { name: TARGET_NAME })
      .boundingBox();
    if (!initialImageBounds) throw new Error('Missing initial portrait bounds');
    const initialReference = await captureCurrentFrame(session);
    const frames = await capturePaintSequence(page, session, async () => {
      await thirdPortrait.click();
      await expect(thirdPortrait).toHaveAttribute('aria-pressed', 'true');
      await waitForTapPreviewToSettle(dialog);
    });
    const finalBounds = await dialog.boundingBox();
    if (!finalBounds) throw new Error('Missing final modal bounds');
    const finalImageBounds = await dialog
      .getByRole('img', { name: TARGET_NAME })
      .boundingBox();
    if (!finalImageBounds) throw new Error('Missing final portrait bounds');
    const finalReference = await captureCurrentFrame(session);
    await testInfo.attach('portrait-switch-initial-reference', {
      body: initialReference,
      contentType: 'image/png',
    });
    await testInfo.attach('portrait-switch-final-reference', {
      body: finalReference,
      contentType: 'image/png',
    });

    const decoded = await Promise.all([
      galleryReference,
      initialReference,
      finalReference,
      ...frames,
    ].map(decodeFrame));
    assertCompatibleFrames(decoded);
    const [gallery, initial, final, ...sequence] = decoded;
    const viewport = page.viewportSize();
    if (!viewport) throw new Error('Missing viewport for paint analysis');
    const analysisBounds = mapCssBoxToFrame(
      gallery!,
      intersectBoxes(initialBounds, finalBounds),
      viewport,
    );
    const excludedBounds = [initialImageBounds, finalImageBounds].map((bounds) => (
      mapCssBoxToFrame(gallery!, bounds, viewport)
    ));
    // Both detectors exclude the changing portrait. Measure their coverage
    // against the same inset and exclusions used to select candidate pixels.
    const analysisPixelCount = eligiblePixelCount({ frame: gallery!, bounds: analysisBounds, excludedBounds });
    const galleryCandidates = galleryCandidateIndexes({
      galleryReference: gallery!,
      oldReference: initial!,
      targetReference: final!,
      bounds: analysisBounds,
      excludedBounds,
      minimumReferenceDistance: MIN_GALLERY_REFERENCE_DISTANCE,
    });
    const stableSurfaceCandidates = stableSurfaceCandidateIndexes({
      oldReference: initial!,
      targetReference: final!,
      bounds: analysisBounds,
      excludedBounds,
    });
    const galleryClassifications = sequence.map((frame) => classifyGalleryExposure({
      frame,
      galleryReference: gallery!,
      oldReference: initial!,
      targetReference: final!,
      candidatePixelIndexes: galleryCandidates,
      maxConnectedBlocks: MAX_CONNECTED_PAINT_ANOMALY_BLOCKS,
      maxMatchRatio: MAX_GALLERY_PAINT_MATCH_RATIO,
    }));
    const surfaceHoleClassifications = sequence.map((frame) => classifyStableSurfaceHole({
      frame,
      oldReference: initial!,
      targetReference: final!,
      candidatePixelIndexes: stableSurfaceCandidates,
      maxConnectedBlocks: MAX_CONNECTED_PAINT_ANOMALY_BLOCKS,
    }));
    const galleryMatchRatios = galleryClassifications.map(
      (classification) => classification.matchRatio,
    );
    const galleryCoverage = evaluateDetectionCoverage({
      candidateBlockCount: galleryClassifications[0]?.candidateBlockCount ?? 0,
      candidatePixelCount: galleryCandidates.length,
      eligiblePixelCount: analysisPixelCount,
    });
    const stableSurfaceCoverage = evaluateDetectionCoverage({
      candidateBlockCount: surfaceHoleClassifications[0]?.candidateBlockCount ?? 0,
      candidatePixelCount: stableSurfaceCandidates.length,
      eligiblePixelCount: analysisPixelCount,
    });

    await attachWorstFrame(testInfo, 'portrait-switch', frames, galleryMatchRatios);
    await testInfo.attach('portrait-switch-classifier-metrics', {
      body: Buffer.from(JSON.stringify({
        galleryCoverage,
        stableSurfaceCoverage,
        gallery: galleryClassifications.map((classification) => ({
          exposed: classification.exposed,
          matchRatio: classification.matchRatio,
          matchedBlockCount: classification.matchedBlockCount,
        })),
        surfaceHoles: surfaceHoleClassifications.map((classification) => ({
          exposed: classification.exposed,
          matchedBlockCount: classification.matchedBlockCount,
        })),
      }, null, 2)),
      contentType: 'application/json',
    });
    expect(galleryCoverage.sufficient).toBe(true);
    expect(stableSurfaceCoverage.sufficient).toBe(true);
    expect(sequence.length).toBeGreaterThan(2);
    expect(galleryClassifications.every((classification) => !classification.exposed)).toBe(true);
    expect(surfaceHoleClassifications.every((classification) => !classification.exposed)).toBe(true);
    expect(Math.max(...galleryMatchRatios)).toBeLessThanOrEqual(MAX_GALLERY_PAINT_MATCH_RATIO);
    await expect(dialog.getByRole('img', { name: TARGET_NAME })).toBeVisible();
  } finally {
    await session.detach();
  }
});
