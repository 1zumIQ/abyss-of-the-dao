import { spawn } from 'node:child_process';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { performance } from 'node:perf_hooks';

import {
  chromium,
  expect,
  type Browser,
  type CDPSession,
  type Locator,
  type Page,
} from '@playwright/test';
import {
  classifyGalleryExposure,
  classifyStableSurfaceHole,
  eligiblePixelCount,
  evaluateDetectionCoverage,
  galleryCandidateIndexes,
  analysisSizeForDisplay,
  scalePixelBox,
  stableSurfaceCandidateIndexes,
  type PixelBlock,
  type PixelBox,
  type PixelFrame,
  type PixelSize,
} from '@daoyuan/verification/android-modal/display-analysis';
import sharp from 'sharp';

type Box = PixelBox;

type RawFrame = PixelFrame & {
  data: Buffer;
};

type DisplayMapping = {
  displayPng: Buffer;
  pageOffset: {
    x: number;
    y: number;
    pageWidth: number;
    pageHeight: number;
    displayHeight: number;
    score: number;
  };
  viewport: { width: number; height: number };
};

type DisplayReference = {
  bounds: Box;
  imageBounds: Box;
  frame: RawFrame;
  path: string;
  source: string | null;
  mapping: Omit<DisplayMapping, 'displayPng'>;
};

type RecordedAction = {
  actionAtMs: number;
  label: string;
  markerBounds: Box;
  markerColor: readonly [number, number, number];
  presentedImageAtCommit: {
    complete: boolean;
    naturalWidth: number;
    source: string | null;
  };
  oldReference: DisplayReference;
  targetReference: DisplayReference;
};

type VideoFrame = {
  path: string;
  pts: number;
};

type SwitchMetrics = {
  label: string;
  firstTargetMs: number | null;
  stableMs: number | null;
  maxFrameGapMs: number;
  maxGalleryMatchRatio: number;
  maxGalleryTileBlockCount: number;
  maxSurfaceHoleBlockCount: number;
  galleryCoverage: ReturnType<typeof evaluateDetectionCoverage>;
  stableSurfaceCoverage: ReturnType<typeof evaluateDetectionCoverage>;
  discriminatingPixelRatio: number;
  frameCount: number;
  markerDetected: boolean;
  markerFrameIndex: number | null;
  targetFinalMatchRatios: number[];
  targetFeatureRatios: number[];
  presentedImageAtCommit: RecordedAction['presentedImageAtCommit'];
  worstFrame?: string;
  galleryMask?: string;
  surfaceHoleMask?: string;
};

type CommandResult = {
  stdout: Buffer;
  stderr: Buffer;
  exitCode: number | null;
};

const DEFAULT_ADB_PATH = process.env.ANDROID_HOME
  ? join(process.env.ANDROID_HOME, 'platform-tools', 'adb')
  : 'adb';
const ADB_PATH = process.env.ANDROID_MODAL_ADB ?? DEFAULT_ADB_PATH;
const BASE_URL = process.env.ANDROID_MODAL_BASE_URL ?? 'http://127.0.0.1:3000';
const CHARACTER_NAME = process.env.ANDROID_MODAL_CHARACTER ?? '李铭';
const BROWSER_PACKAGE = process.env.ANDROID_MODAL_PACKAGE ?? 'com.android.chrome';
const DEVTOOLS_SOCKET = process.env.ANDROID_MODAL_DEVTOOLS_SOCKET ?? 'chrome_devtools_remote';
const SHOULD_LAUNCH = process.env.ANDROID_MODAL_LAUNCH !== 'false';
const GALLERY_SEED = Number(process.env.ANDROID_MODAL_GALLERY_SEED ?? 47);
const MAX_FRAME_GAP_MS = Number(process.env.ANDROID_MODAL_MAX_FRAME_GAP_MS ?? 100);
const MAX_FIRST_TARGET_MS = Number(process.env.ANDROID_MODAL_MAX_FIRST_TARGET_MS ?? 100);
const MAX_VARIANT_FIRST_TARGET_MS = Number(
  process.env.ANDROID_MODAL_MAX_VARIANT_FIRST_TARGET_MS ?? 120,
);
const MAX_STABLE_MS = Number(process.env.ANDROID_MODAL_MAX_STABLE_MS ?? 400);
const MAX_COLD_STABLE_MS = Number(
  process.env.ANDROID_MODAL_MAX_COLD_STABLE_MS ?? 1_200,
);
const MAX_GALLERY_MATCH_RATIO = Number(
  process.env.ANDROID_MODAL_MAX_GALLERY_MATCH_RATIO ?? 0.08,
);
const MIN_GALLERY_REFERENCE_DISTANCE = 16;
const STABLE_FINAL_MATCH_RATIO = 0.72;
const STABLE_TARGET_FEATURE_RATIO = 0.75;
const STABLE_SAMPLE_COUNT = 3;
const MIN_RESIZE_HEIGHT_RATIO = 0.05;
const MAX_DISPLAY_MAPPING_DRIFT_PX = 4;
const POST_MAPPING_CAPTURE_SETTLE_MS = 250;
const MAX_GALLERY_TILE_BLOCKS = Number(
  process.env.ANDROID_MODAL_MAX_GALLERY_TILE_BLOCKS ?? 5,
);
const MAX_SURFACE_HOLE_BLOCKS = Number(
  process.env.ANDROID_MODAL_MAX_SURFACE_HOLE_BLOCKS ?? 5,
);
const RECORDING_TIME_LIMIT_SECONDS = Number(
  process.env.ANDROID_MODAL_RECORDING_TIME_LIMIT_SECONDS ?? 90,
);
const ACTION_MARKER_COLORS = [
  [255, 0, 255],
  [0, 255, 255],
  [255, 255, 0],
  [255, 64, 0],
  [64, 255, 0],
  [128, 0, 255],
  [255, 0, 128],
] as const;
const ANALYSIS_WIDTH = Number(process.env.ANDROID_MODAL_ANALYSIS_WIDTH ?? 360);
const ACTION_MARKER_ID = 'daoyuan-android-action-marker';
const ACTION_MARKER_BASE_COLOR = 'rgb(16 16 16)';
const CLICK_STATE_KEY = 'daoyuan.android-e2e.click-state';
const ACTION_MARKER_HOLD_MS = 250;
const RUN_ID = `${process.pid}-${Date.now()}`;
const REMOTE_RECORDING = `/sdcard/daoyuan-modal-display-e2e-${RUN_ID}.mp4`;
const ARTIFACT_ROOT = process.env.ANDROID_MODAL_ARTIFACT_DIR
  ?? join('/tmp', 'daoyuan-android-modal-e2e', new Date().toISOString().replaceAll(':', '-'));

function runCommand(
  command: string,
  args: readonly string[],
  options: { allowFailure?: boolean } = {},
): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...args], {
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk));
    child.on('error', reject);
    child.on('close', (code) => {
      const result = {
        stdout: Buffer.concat(stdout),
        stderr: Buffer.concat(stderr),
        exitCode: code,
      };
      if (code === 0 || options.allowFailure) {
        resolve(result);
        return;
      }
      reject(new Error([
        `${command} ${args.join(' ')} exited with ${code ?? 'no status'}`,
        result.stderr.toString('utf8').trim(),
      ].filter(Boolean).join('\n')));
    });
  });
}

function adbArgs(serial: string, ...args: string[]) {
  return ['-s', serial, ...args];
}

async function resolveSerial() {
  const requested = process.env.ANDROID_MODAL_SERIAL?.trim();
  const result = await runCommand(ADB_PATH, ['devices']);
  const devices = result.stdout
    .toString('utf8')
    .split('\n')
    .slice(1)
    .map((line) => line.trim().split(/\s+/u))
    .filter((parts) => parts[0] && parts[1] === 'device')
    .map((parts) => parts[0]!);
  if (requested) {
    if (!devices.includes(requested)) {
      throw new Error(`Android device ${requested} is not connected and authorized`);
    }
    return requested;
  }
  if (devices.length !== 1) {
    throw new Error(
      `Expected exactly one Android device, found ${devices.length}; set ANDROID_MODAL_SERIAL`,
    );
  }
  return devices[0]!;
}

async function decodeFrame(input: Buffer | string): Promise<RawFrame> {
  const decoded = await sharp(input)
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

function colorDistance(left: RawFrame, right: RawFrame, pixelIndex: number) {
  const leftOffset = pixelIndex * left.channels;
  const rightOffset = pixelIndex * right.channels;
  return Math.max(
    Math.abs(left.data[leftOffset]! - right.data[rightOffset]!),
    Math.abs(left.data[leftOffset + 1]! - right.data[rightOffset + 1]!),
    Math.abs(left.data[leftOffset + 2]! - right.data[rightOffset + 2]!),
  );
}

function colorDistanceAt(
  left: RawFrame,
  leftPixelIndex: number,
  right: RawFrame,
  rightPixelIndex: number,
) {
  const leftOffset = leftPixelIndex * left.channels;
  const rightOffset = rightPixelIndex * right.channels;
  return Math.max(
    Math.abs(left.data[leftOffset]! - right.data[rightOffset]!),
    Math.abs(left.data[leftOffset + 1]! - right.data[rightOffset + 1]!),
    Math.abs(left.data[leftOffset + 2]! - right.data[rightOffset + 2]!),
  );
}

function intersectBoxes(left: Box, right: Box): Box {
  const x = Math.max(left.x, right.x);
  const y = Math.max(left.y, right.y);
  const farX = Math.min(left.x + left.width, right.x + right.width);
  const farY = Math.min(left.y + left.height, right.y + right.height);
  if (farX <= x || farY <= y) throw new Error('Portrait display bounds do not overlap');
  return { x, y, width: farX - x, height: farY - y };
}

function pixelIndexes(frame: RawFrame, bounds: Box) {
  const left = Math.max(0, Math.ceil(bounds.x) + 2);
  const top = Math.max(0, Math.ceil(bounds.y) + 2);
  const right = Math.min(frame.width, Math.floor(bounds.x + bounds.width) - 2);
  const bottom = Math.min(frame.height, Math.floor(bounds.y + bounds.height) - 2);
  const indexes: number[] = [];
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) indexes.push(y * frame.width + x);
  }
  return indexes;
}

function pixelMatchesColor(
  frame: RawFrame,
  pixelIndex: number,
  color: readonly [number, number, number],
  tolerance: number,
) {
  const offset = pixelIndex * frame.channels;
  return Math.max(
    Math.abs(frame.data[offset]! - color[0]),
    Math.abs(frame.data[offset + 1]! - color[1]),
    Math.abs(frame.data[offset + 2]! - color[2]),
  ) <= tolerance;
}

function firstStableIndex(
  finalMatchRatios: readonly number[],
  targetFeatureRatios: readonly number[],
  sampleCount: number,
) {
  for (let index = 0; index <= finalMatchRatios.length - sampleCount; index += 1) {
    const stable = finalMatchRatios
      .slice(index, index + sampleCount)
      .every((finalMatchRatio, offset) => (
        finalMatchRatio >= STABLE_FINAL_MATCH_RATIO
        && targetFeatureRatios[index + offset]! >= STABLE_TARGET_FEATURE_RATIO
      ));
    if (stable) {
      return index;
    }
  }
  return -1;
}

function decodedRequestPath(url: string) {
  return decodeURIComponent(new URL(url).pathname);
}

function isRawPortraitRequest(url: string) {
  return decodedRequestPath(url).startsWith('/characters/images/');
}

function isOptimizedPortraitBackingRequest(url: string) {
  const requestUrl = new URL(url);
  const optimizedSource = requestUrl.searchParams.get('url');
  return decodedRequestPath(url).startsWith('/_daoyuan/image/characters/images/')
    || (optimizedSource !== null
      && decodeURIComponent(optimizedSource)
        .startsWith('/_daoyuan/image/characters/images/'));
}

function relativeHeightDifference(first: Box, second: Box) {
  return Math.abs(first.height - second.height) / Math.max(first.height, second.height);
}

async function decodeBackingResourcesBeforeInput(page: Page, urls: readonly string[]) {
  return page.evaluate(async (resources) => {
    const retainedImages: HTMLImageElement[] = [];
    const results: Array<{
      complete: boolean;
      error?: string;
      naturalWidth: number;
      source: string;
    }> = [];
    for (const resource of resources) {
      const image = new Image();
      image.decoding = 'async';
      image.src = resource;
      try {
        await image.decode();
        retainedImages.push(image);
        results.push({
          complete: image.complete,
          naturalWidth: image.naturalWidth,
          source: image.currentSrc || image.src,
        });
      } catch (error) {
        results.push({
          complete: image.complete,
          error: error instanceof Error ? error.message : String(error),
          naturalWidth: image.naturalWidth,
          source: image.currentSrc || image.src,
        });
      }
    }
    Reflect.set(
      window,
      Symbol.for('daoyuan.android-e2e.decoded-portrait-backings'),
      retainedImages,
    );
    return results;
  }, urls);
}

async function captureDisplay(serial: string) {
  const result = await runCommand(
    ADB_PATH,
    adbArgs(serial, 'exec-out', 'screencap', '-p'),
  );
  return result.stdout;
}

async function bestPageOffset(displayPng: Buffer, pagePng: Buffer) {
  const [display, page] = await Promise.all([
    decodeFrame(displayPng),
    decodeFrame(pagePng),
  ]);
  const horizontalScale = display.width / page.width;
  const scaledPageHeight = Math.round(page.height * horizontalScale);
  const candidateLimit = Math.max(0, display.height - scaledPageHeight);
  let bestOffset = 0;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let candidate = 0; candidate <= candidateLimit; candidate += 1) {
    let score = 0;
    let samples = 0;
    for (let pageY = 16; pageY < page.height - 16; pageY += 48) {
      const displayY = candidate + Math.round(pageY * horizontalScale);
      if (displayY < 0 || displayY >= display.height) continue;
      for (let pageX = 16; pageX < page.width - 16; pageX += 48) {
        const displayX = Math.min(
          display.width - 1,
          Math.round(pageX * horizontalScale),
        );
        const pageIndex = pageY * page.width + pageX;
        const displayIndex = displayY * display.width + displayX;
        score += colorDistanceAt(page, pageIndex, display, displayIndex);
        samples += 1;
      }
    }
    const normalized = samples > 0 ? score / samples : Number.POSITIVE_INFINITY;
    if (normalized < bestScore) {
      bestScore = normalized;
      bestOffset = candidate;
    }
  }
  return {
    x: 0,
    y: bestOffset,
    pageHeight: scaledPageHeight,
    pageWidth: display.width,
    displayHeight: display.height,
    score: bestScore,
  };
}

async function captureDisplayMapping(serial: string, page: Page): Promise<DisplayMapping> {
  const [displayPng, pagePng, viewport] = await Promise.all([
    captureDisplay(serial),
    page.screenshot(),
    page.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
    })),
  ]);
  return {
    displayPng,
    pageOffset: await bestPageOffset(displayPng, pagePng),
    viewport,
  };
}

function assertStableDisplayMapping(
  baseline: Omit<DisplayMapping, 'displayPng'>,
  current: DisplayMapping,
  label: string,
) {
  const drift = {
    offsetX: Math.abs(current.pageOffset.x - baseline.pageOffset.x),
    offsetY: Math.abs(current.pageOffset.y - baseline.pageOffset.y),
    pageWidth: Math.abs(current.pageOffset.pageWidth - baseline.pageOffset.pageWidth),
    pageHeight: Math.abs(current.pageOffset.pageHeight - baseline.pageOffset.pageHeight),
    displayHeight: Math.abs(
      current.pageOffset.displayHeight - baseline.pageOffset.displayHeight,
    ),
    viewportWidth: Math.abs(current.viewport.width - baseline.viewport.width),
    viewportHeight: Math.abs(current.viewport.height - baseline.viewport.height),
  };
  if (Object.values(drift).some((difference) => difference > MAX_DISPLAY_MAPPING_DRIFT_PX)) {
    throw new Error(`Android display mapping drifted during ${label}: ${JSON.stringify(drift)}`);
  }
}

function mapCssBoxToAnalysis(
  bounds: Box,
  viewport: { width: number; height: number },
  pageOffset: {
    x: number;
    y: number;
    pageWidth: number;
    pageHeight: number;
    displayHeight: number;
  },
  analysisSize: PixelSize,
) {
  const horizontalScale = pageOffset.pageWidth / viewport.width;
  const verticalScale = pageOffset.pageHeight / viewport.height;
  return scalePixelBox({
    x: pageOffset.x + bounds.x * horizontalScale,
    y: pageOffset.y + bounds.y * verticalScale,
    width: bounds.width * horizontalScale,
    height: bounds.height * verticalScale,
  }, {
    width: pageOffset.pageWidth,
    height: pageOffset.displayHeight,
  }, analysisSize);
}

async function downscaleReference(
  png: Buffer,
  path: string,
  analysisSize: PixelSize,
) {
  const buffer = await sharp(png)
    .resize({
      width: analysisSize.width,
      height: analysisSize.height,
      fit: 'fill',
    })
    .png()
    .toBuffer();
  await writeFile(path, buffer);
  return decodeFrame(buffer);
}

async function characterLink(page: Page, url: string) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('link', { name: /^View .+ details$/u }).first()).toBeVisible({
    timeout: 60_000,
  });
  const card = page.getByTestId(`character-card-${CHARACTER_NAME}`);
  await expect(
    card,
    `${CHARACTER_NAME} is not mounted for Gallery seed ${GALLERY_SEED}; set ANDROID_MODAL_GALLERY_SEED`,
  ).toBeVisible({ timeout: 20_000 });
  const link = card.getByRole('link', { name: `View ${CHARACTER_NAME} details` });
  await expect(link).toBeVisible();
  await page.locator('img:visible').evaluateAll(async (images) => {
    await Promise.all(images.map(async (image) => {
      const element = image as HTMLImageElement;
      if (!element.complete) {
        await new Promise<void>((resolve) => {
          element.addEventListener('load', () => resolve(), { once: true });
          element.addEventListener('error', () => resolve(), { once: true });
        });
      }
      await element.decode().catch(() => undefined);
    }));
  });
  const portraitResources = await card.locator('img').evaluateAll((images) => images.flatMap((image) => {
    const element = image as HTMLImageElement;
    return [element.currentSrc, element.src].filter(Boolean);
  }));
  const initialPortraitFingerprint = portraitResources
    .map((resource) => resource.match(/\.image\.([a-f\d]+)\.webp/iu)?.[1])
    .find(Boolean);
  if (!initialPortraitFingerprint) {
    throw new Error(`Cannot identify ${CHARACTER_NAME}'s initial portrait resource`);
  }
  return { link, initialPortraitFingerprint };
}

async function openCharacterModal(page: Page, link: Locator) {
  await link.click();
  const dialog = page.getByRole('dialog', { name: CHARACTER_NAME, exact: true });
  await expect(dialog).toBeVisible({ timeout: 60_000 });
  await expect(dialog.getByRole('img', { name: CHARACTER_NAME })).toBeVisible({
    timeout: 60_000,
  });
  return dialog;
}

async function waitForTapPreviewToSettle(dialog: Locator) {
  const preview = dialog.getByTestId('modal-portrait-preview');
  await expect(preview).toBeVisible({ timeout: 1_500 });
  await expect(preview).toHaveCount(0, { timeout: 3_000 });
}

async function referenceForCurrentState(
  serial: string,
  page: Page,
  dialog: Locator,
  label: string,
  baselineMapping: Omit<DisplayMapping, 'displayPng'>,
  analysisSize: PixelSize,
) {
  const image = dialog.getByRole('img', { name: CHARACTER_NAME });
  await expect.poll(async () => image.evaluate((element) => {
    const portrait = element as HTMLImageElement;
    return portrait.complete && portrait.naturalWidth > 0;
  }), {
    message: `Expected the accessible portrait resource to decode for ${label}`,
    timeout: 10_000,
  }).toBe(true);
  const [mapping, bounds, imageBounds, imageState] = await Promise.all([
    captureDisplayMapping(serial, page),
    dialog.boundingBox(),
    image.boundingBox(),
    image.evaluate((element) => {
      const portrait = element as HTMLImageElement;
      return {
        complete: portrait.complete,
        naturalWidth: portrait.naturalWidth,
        source: portrait.currentSrc || portrait.src || null,
      };
    }),
  ]);
  assertStableDisplayMapping(baselineMapping, mapping, label);
  if (!bounds) throw new Error(`Missing dialog bounds for ${label}`);
  if (!imageBounds) throw new Error(`Missing portrait bounds for ${label}`);
  if (!imageState.complete || imageState.naturalWidth <= 0 || !imageState.source) {
    throw new Error(`The accessible portrait resource is not decoded for ${label}`);
  }
  const path = join(ARTIFACT_ROOT, `reference-${label}.png`);
  return {
    bounds: mapCssBoxToAnalysis(
      bounds,
      mapping.viewport,
      mapping.pageOffset,
      analysisSize,
    ),
    imageBounds: mapCssBoxToAnalysis(
      imageBounds,
      mapping.viewport,
      mapping.pageOffset,
      analysisSize,
    ),
    frame: await downscaleReference(mapping.displayPng, path, analysisSize),
    path,
    source: imageState.source,
    mapping: {
      pageOffset: mapping.pageOffset,
      viewport: mapping.viewport,
    },
  } satisfies DisplayReference;
}

async function captureDimmedGalleryReference(
  serial: string,
  page: Page,
  dialog: Locator,
) {
  const dialogElement = await dialog.elementHandle();
  if (!dialogElement) throw new Error('Missing dialog for dimmed Gallery reference');
  await dialogElement.evaluate(() => {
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
    return await captureDisplay(serial);
  } finally {
    await page.evaluate(() => {
      document.getElementById('daoyuan-e2e-dimmed-gallery-reference')?.remove();
    });
    await page.evaluate(() => new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }));
  }
}

async function mountActionMarker(page: Page) {
  await page.evaluate(({ baseColor, markerId }) => {
    document.getElementById(markerId)?.remove();
    const marker = document.createElement('div');
    marker.id = markerId;
    Object.assign(marker.style, {
      position: 'fixed',
      top: '1px',
      left: '1px',
      width: '16px',
      height: '16px',
      zIndex: '2147483647',
      pointerEvents: 'none',
      contain: 'strict',
      transform: 'translateZ(0)',
      transition: 'none',
      willChange: 'background-color',
      background: baseColor,
    });
    document.body.append(marker);
  }, { baseColor: ACTION_MARKER_BASE_COLOR, markerId: ACTION_MARKER_ID });
  await page.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));
}

async function armActionMarker(
  target: Locator,
  color: readonly [number, number, number],
) {
  await target.evaluate((element, { markerId, rgb: [red, green, blue] }) => {
    element.addEventListener('click', () => {
      const marker = document.getElementById(markerId);
      if (!marker) throw new Error('Android action marker is not mounted');
      marker.style.background = `rgb(${red} ${green} ${blue})`;
    }, { capture: true, once: true });
  }, { markerId: ACTION_MARKER_ID, rgb: color });
}

async function resetActionMarker(page: Page) {
  await page.evaluate(({ baseColor, markerId }) => {
    const marker = document.getElementById(markerId);
    if (marker) marker.style.background = baseColor;
  }, { baseColor: ACTION_MARKER_BASE_COLOR, markerId: ACTION_MARKER_ID });
}

async function unmountActionMarker(page: Page) {
  await page.evaluate((markerId) => {
    document.getElementById(markerId)?.remove();
  }, ACTION_MARKER_ID);
}

async function tapLocator(session: CDPSession, target: Locator) {
  await target.scrollIntoViewIfNeeded();
  const bounds = await target.boundingBox();
  if (!bounds) throw new Error('Cannot tap an element without display bounds');
  const clickToken = `${RUN_ID}-${performance.now()}`;
  await target.evaluate((element, { key, token }) => {
    const state = { clicked: false, token };
    Reflect.set(window, Symbol.for(key), state);
    element.addEventListener('click', () => {
      state.clicked = true;
    }, { capture: true, once: true });
  }, { key: CLICK_STATE_KEY, token: clickToken });
  const point = {
    x: bounds.x + bounds.width / 2,
    y: bounds.y + bounds.height / 2,
    id: 1,
    radiusX: 4,
    radiusY: 4,
    force: 1,
  };
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [point],
  });
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
  await target.evaluate(async (_element, { key, token }) => {
    const symbol = Symbol.for(key);
    const state = Reflect.get(window, symbol) as { clicked: boolean; token: string } | undefined;
    if (!state || state.token !== token) {
      throw new Error('Android click completion state was replaced');
    }
    const deadline = performance.now() + 2_000;
    try {
      while (!state.clicked) {
        if (performance.now() >= deadline) {
          throw new Error('Android touch did not produce a click');
        }
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => resolve());
        });
      }
    } finally {
      Reflect.deleteProperty(window, symbol);
    }
  }, { key: CLICK_STATE_KEY, token: clickToken });
}

async function ownedScreenrecordProcessIds(serial: string, remotePath: string) {
  const processList = await runCommand(
    ADB_PATH,
    adbArgs(serial, 'shell', 'ps', '-A', '-o', 'PID,ARGS'),
  );
  return processList.stdout
    .toString('utf8')
    .split('\n')
    .filter((line) => line.includes('screenrecord') && line.includes(remotePath))
    .map((line) => line.trim().match(/^(\d+)\s/u)?.[1])
    .filter((pid): pid is string => Boolean(pid));
}

async function waitForOwnedScreenrecordExit(
  serial: string,
  remotePath: string,
  timeoutMs: number,
) {
  const deadline = performance.now() + timeoutMs;
  let processIds = await ownedScreenrecordProcessIds(serial, remotePath);
  while (processIds.length > 0 && performance.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    processIds = await ownedScreenrecordProcessIds(serial, remotePath);
  }
  return processIds;
}

async function stopOwnedScreenrecordProcesses(serial: string, remotePath: string) {
  let processIds = await ownedScreenrecordProcessIds(serial, remotePath);
  for (const { signal, timeoutMs } of [
    { signal: '-2', timeoutMs: 8_000 },
    { signal: '-15', timeoutMs: 2_000 },
    { signal: '-9', timeoutMs: 1_000 },
  ] as const) {
    if (processIds.length === 0) return;
    for (const processId of processIds) {
      await runCommand(
        ADB_PATH,
        adbArgs(serial, 'shell', 'kill', signal, processId),
        { allowFailure: true },
      );
    }
    processIds = await waitForOwnedScreenrecordExit(serial, remotePath, timeoutMs);
  }
  if (processIds.length > 0) {
    throw new Error(
      `Could not stop owned Android screenrecord process(es): ${processIds.join(', ')}`,
    );
  }
}

async function startRecording(
  serial: string,
) {
  if (
    !Number.isInteger(RECORDING_TIME_LIMIT_SECONDS)
    || RECORDING_TIME_LIMIT_SECONDS < 1
    || RECORDING_TIME_LIMIT_SECONDS > 180
  ) {
    throw new Error('ANDROID_MODAL_RECORDING_TIME_LIMIT_SECONDS must be an integer from 1 to 180');
  }
  const existingRecorders = await runCommand(
    ADB_PATH,
    adbArgs(serial, 'shell', 'pidof', 'screenrecord'),
    { allowFailure: true },
  );
  if (existingRecorders.stdout.toString('utf8').trim()) {
    throw new Error('Another Android screenrecord is active; refusing to interrupt it');
  }
  await runCommand(
    ADB_PATH,
    adbArgs(serial, 'shell', 'rm', '-f', REMOTE_RECORDING),
  );
  const child = spawn(ADB_PATH, adbArgs(
    serial,
    'shell',
    'screenrecord',
    '--bit-rate',
    '6000000',
    '--time-limit',
    String(RECORDING_TIME_LIMIT_SECONDS),
    REMOTE_RECORDING,
  ), {
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stderr: Buffer[] = [];
  child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk));
  const startedAt = performance.now();
  type CloseResult = {
    code: number | null;
    error?: Error;
    signal: NodeJS.Signals | null;
  };
  let closeResult: CloseResult | undefined;
  let resolveClosed!: (result: CloseResult) => void;
  const closed = new Promise<CloseResult>((resolve) => {
    resolveClosed = resolve;
  });
  const recordClose = (result: CloseResult) => {
    if (closeResult) return;
    closeResult = result;
    resolveClosed(result);
  };
  child.once('error', (error) => {
    recordClose({ code: null, error, signal: null });
  });
  child.once('close', (code, signal) => {
    recordClose({ code, signal });
  });
  const waitForChildClose = async (timeoutMs: number) => {
    if (closeResult) return closeResult;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<undefined>((resolve) => {
      timeoutId = setTimeout(() => resolve(undefined), timeoutMs);
    });
    return Promise.race([closed, timeout]).finally(() => {
      if (timeoutId) clearTimeout(timeoutId);
    });
  };
  let processId: string | undefined;
  let discoveryError: string | undefined;
  for (let attempt = 0; attempt < 40 && !processId; attempt += 1) {
    const matches = await ownedScreenrecordProcessIds(serial, REMOTE_RECORDING);
    if (matches.length > 1) {
      discoveryError = 'Multiple screenrecord processes matched this run';
      break;
    }
    processId = matches[0];
    if (closeResult) break;
    if (!processId) await new Promise((resolve) => setTimeout(resolve, 50));
  }
  if (!processId || discoveryError) {
    const cleanupErrors: string[] = [];
    await stopOwnedScreenrecordProcesses(serial, REMOTE_RECORDING).catch((error: unknown) => {
      cleanupErrors.push(error instanceof Error ? error.message : String(error));
    });
    if (!closeResult) child.kill('SIGTERM');
    const result = await waitForChildClose(2_000);
    await stopOwnedScreenrecordProcesses(serial, REMOTE_RECORDING).catch((error: unknown) => {
      cleanupErrors.push(error instanceof Error ? error.message : String(error));
    });
    const detail = discoveryError
      ?? result?.error?.message
      ?? ([result?.code, result?.signal].filter(Boolean).join('/') || 'unknown close result');
    throw new Error([
      `Could not resolve the exact Android screenrecord process: ${detail}`,
      ...cleanupErrors,
    ].join('\n'));
  }
  let stopped = false;

  return {
    startedAt,
    remotePath: REMOTE_RECORDING,
    processId,
    async stop() {
      if (stopped) return;
      await stopOwnedScreenrecordProcesses(serial, REMOTE_RECORDING);
      let result = await waitForChildClose(2_000);
      if (!result) {
        child.kill('SIGTERM');
        result = await waitForChildClose(2_000);
      }
      const remainingProcessIds = await ownedScreenrecordProcessIds(
        serial,
        REMOTE_RECORDING,
      );
      if (!result || remainingProcessIds.length > 0) {
        throw new Error([
          'Timed out while finalizing Android screenrecord',
          remainingProcessIds.length > 0
            ? `owned process(es) still running: ${remainingProcessIds.join(', ')}`
            : undefined,
          Buffer.concat(stderr).toString('utf8').trim(),
        ].filter(Boolean).join('\n'));
      }
      stopped = true;
      if (result.error || result.code !== 0 || result.signal !== null) {
        const detail = result.error?.message
          ?? `code ${String(result.code)}, signal ${String(result.signal)}`;
        const message = Buffer.concat(stderr).toString('utf8').trim();
        throw new Error([`Android screenrecord failed: ${detail}`, message].filter(Boolean).join('\n'));
      }
    },
  };
}

async function extractVideoFrames(videoPath: string, analysisSize: PixelSize) {
  const frameDirectory = join(ARTIFACT_ROOT, 'frames');
  await mkdir(frameDirectory, { recursive: true });
  const probe = await runCommand('ffprobe', [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=width,height:frame=best_effort_timestamp_time',
    '-of',
    'json',
    videoPath,
  ]);
  const parsed = JSON.parse(probe.stdout.toString('utf8')) as {
    frames?: Array<{ best_effort_timestamp_time?: string }>;
    streams?: Array<{ height?: number; width?: number }>;
  };
  const sourceSize = parsed.streams?.[0];
  if (
    !sourceSize
    || !Number.isInteger(sourceSize.width)
    || !Number.isInteger(sourceSize.height)
    || sourceSize.width! <= 0
    || sourceSize.height! <= 0
  ) {
    throw new Error('Cannot determine the Android screenrecord dimensions');
  }
  await runCommand('ffmpeg', [
    '-v',
    'error',
    '-i',
    videoPath,
    '-vf',
    `scale=${analysisSize.width}:${analysisSize.height}`,
    '-fps_mode',
    'passthrough',
    join(frameDirectory, '%06d.png'),
  ]);
  const timestamps = (parsed.frames ?? [])
    .map((frame) => Number(frame.best_effort_timestamp_time))
    .filter(Number.isFinite);
  return {
    frames: timestamps.map((pts, index) => ({
      path: join(frameDirectory, `${String(index + 1).padStart(6, '0')}.png`),
      pts,
    } satisfies VideoFrame)),
    sourceSize: {
      width: sourceSize.width!,
      height: sourceSize.height!,
    },
  };
}

async function writeDetectionMask(options: {
  blocks: readonly PixelBlock[];
  frame: RawFrame;
  framePath: string;
  label: string;
  matches: (index: number) => boolean;
  prefix: string;
}) {
  const { blocks, frame, framePath, label, matches, prefix } = options;
  if (blocks.length === 0) return undefined;
  const mask = Buffer.alloc(frame.width * frame.height * 4);
  for (const block of blocks) {
    for (const index of block.indexes.filter(matches)) {
      const offset = index * 4;
      mask[offset] = 255;
      mask[offset + 3] = 190;
    }
  }
  const path = join(ARTIFACT_ROOT, `${prefix}-${label}.png`);
  await sharp(framePath)
    .composite([{
      input: mask,
      raw: {
        width: frame.width,
        height: frame.height,
        channels: 4,
      },
    }])
    .png()
    .toFile(path);
  return path;
}

async function analyzeSwitch(
  action: RecordedAction,
  frames: readonly VideoFrame[],
  galleryReference: RawFrame,
  recordingStartedAt: number,
) {
  const estimatedActionPts = (action.actionAtMs - recordingStartedAt) / 1_000;
  const candidates = frames.filter((frame) => (
    // Host time only narrows the search. The painted marker remains the
    // timing origin, so retain enough post-marker video when screenrecord PTS
    // drifts from the host clock over a long native-resolution recording.
    frame.pts >= estimatedActionPts - 0.5
    && frame.pts <= estimatedActionPts + 2.25
  ));
  if (candidates.length < 3) {
    throw new Error(`Not enough display frames around ${action.label}`);
  }
  const bounds = intersectBoxes(
    action.oldReference.bounds,
    action.targetReference.bounds,
  );
  const portraitInterior = pixelIndexes(
    action.oldReference.frame,
    intersectBoxes(
      action.oldReference.imageBounds,
      action.targetReference.imageBounds,
    ),
  );
  const discriminating = portraitInterior.filter((index) => (
    colorDistance(action.oldReference.frame, action.targetReference.frame, index) >= 40
  ));
  if (portraitInterior.length === 0 || discriminating.length === 0) {
    throw new Error(`Missing discriminating portrait pixels for ${action.label}`);
  }
  const excludedBounds = [
    action.oldReference.imageBounds,
    action.targetReference.imageBounds,
  ];
  const galleryCandidates = galleryCandidateIndexes({
    galleryReference,
    oldReference: action.oldReference.frame,
    targetReference: action.targetReference.frame,
    bounds,
    excludedBounds,
    minimumReferenceDistance: MIN_GALLERY_REFERENCE_DISTANCE,
  });
  const stableSurfaceCandidates = stableSurfaceCandidateIndexes({
    oldReference: action.oldReference.frame,
    targetReference: action.targetReference.frame,
    bounds,
    excludedBounds,
  });
  const decoded = await Promise.all(candidates.map((frame) => decodeFrame(frame.path)));
  const targetRatios = decoded.map((frame) => (
    discriminating.filter((index) => (
      colorDistance(frame, action.targetReference.frame, index) <= 24
    )).length / discriminating.length
  ));
  const targetFeatureRatios = decoded.map((frame) => (
    discriminating.filter((index) => (
      colorDistance(frame, action.targetReference.frame, index) + 8
        < colorDistance(frame, action.oldReference.frame, index)
    )).length / discriminating.length
  ));
  const oldRatios = decoded.map((frame) => (
    discriminating.filter((index) => (
      colorDistance(frame, action.oldReference.frame, index) <= 24
    )).length / discriminating.length
  ));
  const galleryClassifications = decoded.map((frame) => classifyGalleryExposure({
    frame,
    galleryReference,
    oldReference: action.oldReference.frame,
    targetReference: action.targetReference.frame,
    candidatePixelIndexes: galleryCandidates,
    maxConnectedBlocks: MAX_GALLERY_TILE_BLOCKS,
    maxMatchRatio: MAX_GALLERY_MATCH_RATIO,
  }));
  const surfaceHoleClassifications = decoded.map((frame) => classifyStableSurfaceHole({
    frame,
    oldReference: action.oldReference.frame,
    targetReference: action.targetReference.frame,
    candidatePixelIndexes: stableSurfaceCandidates,
    maxConnectedBlocks: MAX_SURFACE_HOLE_BLOCKS,
  }));
  const galleryRatios = galleryClassifications.map((classification) => classification.matchRatio);
  const galleryBlockCounts = galleryClassifications.map(
    (classification) => classification.matchedBlockCount,
  );
  const surfaceHoleBlockCounts = surfaceHoleClassifications.map(
    (classification) => classification.matchedBlockCount,
  );
  const markerIndexes = pixelIndexes(action.oldReference.frame, action.markerBounds);
  const markerIndex = decoded.findIndex((frame) => (
    markerIndexes.filter((index) => (
      pixelMatchesColor(frame, index, action.markerColor, 64)
    )).length / markerIndexes.length >= 0.4
  ));
  const inputIndex = markerIndex >= 0 ? markerIndex : Math.max(0, oldRatios.findIndex((ratio) => ratio < 0.9));
  const firstTarget = targetFeatureRatios.findIndex((ratio, index) => (
    index >= inputIndex && ratio >= 0.12
  ));
  const relativeStable = firstStableIndex(
    targetRatios.slice(inputIndex),
    targetFeatureRatios.slice(inputIndex),
    STABLE_SAMPLE_COUNT,
  );
  const stable = relativeStable < 0 ? -1 : inputIndex + relativeStable;
  const startPts = candidates[inputIndex]!.pts;
  const endIndex = stable >= 0 ? stable : candidates.length - 1;
  const activeFrames = candidates.slice(inputIndex, endIndex + 1);
  const frameGaps = activeFrames
    .slice(1)
    .map((frame, index) => (frame.pts - activeFrames[index]!.pts) * 1_000);
  const worstGalleryRatio = Math.max(0, ...galleryRatios);
  const worstGalleryBlockCount = Math.max(0, ...galleryBlockCounts);
  const worstGalleryIndex = galleryBlockCounts.indexOf(worstGalleryBlockCount);
  const worstSurfaceHoleBlockCount = Math.max(0, ...surfaceHoleBlockCounts);
  const worstSurfaceHoleIndex = surfaceHoleBlockCounts.indexOf(worstSurfaceHoleBlockCount);
  const maxGap = Math.max(0, ...frameGaps);
  const maxGapIndex = frameGaps.indexOf(maxGap) + inputIndex + 1;
  const worstIndex = (
    worstGalleryRatio > MAX_GALLERY_MATCH_RATIO
    || worstGalleryBlockCount > MAX_GALLERY_TILE_BLOCKS
  )
    ? worstGalleryIndex
    : worstSurfaceHoleBlockCount > MAX_SURFACE_HOLE_BLOCKS
      ? worstSurfaceHoleIndex
      : maxGapIndex;
  const analysisPixelCount = eligiblePixelCount({
    frame: action.oldReference.frame,
    bounds,
    excludedBounds,
  });
  const galleryCoverage = evaluateDetectionCoverage({
    candidateBlockCount: galleryClassifications[0]?.candidateBlockCount ?? 0,
    candidatePixelCount: galleryCandidates.length,
    eligiblePixelCount: analysisPixelCount,
    minimumCandidatePixelRatio: 0.1,
  });
  const stableSurfaceCoverage = evaluateDetectionCoverage({
    candidateBlockCount: surfaceHoleClassifications[0]?.candidateBlockCount ?? 0,
    candidatePixelCount: stableSurfaceCandidates.length,
    eligiblePixelCount: analysisPixelCount,
  });
  let galleryMask: string | undefined;
  if (worstGalleryBlockCount > 0 && worstGalleryIndex >= 0) {
    galleryMask = await writeDetectionMask({
      blocks: galleryClassifications[worstGalleryIndex]!.matchedBlocks,
      frame: decoded[worstGalleryIndex]!,
      framePath: candidates[worstGalleryIndex]!.path,
      label: action.label,
      prefix: 'gallery-mask',
      matches: (index) => (
        colorDistance(decoded[worstGalleryIndex]!, galleryReference, index) <= 24
      ),
    });
  }
  let surfaceHoleMask: string | undefined;
  if (worstSurfaceHoleBlockCount > 0 && worstSurfaceHoleIndex >= 0) {
    surfaceHoleMask = await writeDetectionMask({
      blocks: surfaceHoleClassifications[worstSurfaceHoleIndex]!.matchedBlocks,
      frame: decoded[worstSurfaceHoleIndex]!,
      framePath: candidates[worstSurfaceHoleIndex]!.path,
      label: action.label,
      prefix: 'surface-hole-mask',
      matches: (index) => Math.min(
        colorDistance(
          decoded[worstSurfaceHoleIndex]!,
          action.oldReference.frame,
          index,
        ),
        colorDistance(
          decoded[worstSurfaceHoleIndex]!,
          action.targetReference.frame,
          index,
        ),
      ) >= 40,
    });
  }

  return {
    label: action.label,
    firstTargetMs: firstTarget < 0
      ? null
      : (candidates[firstTarget]!.pts - startPts) * 1_000,
    stableMs: stable < 0
      ? null
      : (candidates[stable]!.pts - startPts) * 1_000,
    maxFrameGapMs: maxGap,
    maxGalleryMatchRatio: worstGalleryRatio,
    maxGalleryTileBlockCount: worstGalleryBlockCount,
    maxSurfaceHoleBlockCount: worstSurfaceHoleBlockCount,
    galleryCoverage,
    stableSurfaceCoverage,
    discriminatingPixelRatio: discriminating.length / portraitInterior.length,
    frameCount: candidates.length,
    markerDetected: markerIndex >= 0,
    markerFrameIndex: markerIndex >= 0 ? markerIndex : null,
    targetFinalMatchRatios: targetRatios,
    targetFeatureRatios,
    presentedImageAtCommit: action.presentedImageAtCommit,
    worstFrame: candidates[worstIndex]?.path,
    galleryMask,
    surfaceHoleMask,
  } satisfies SwitchMetrics;
}

async function connectToPage(serial: string, deviceUrl: string) {
  const forwarded = await runCommand(
    ADB_PATH,
    adbArgs(serial, 'forward', 'tcp:0', `localabstract:${DEVTOOLS_SOCKET}`),
  );
  const port = forwarded.stdout.toString('utf8').trim();
  if (!/^\d+$/u.test(port)) throw new Error(`Invalid forwarded CDP port: ${port}`);

  try {
    if (SHOULD_LAUNCH) {
      await runCommand(ADB_PATH, adbArgs(
        serial,
        'shell',
        'am',
        'start',
        '-a',
        'android.intent.action.VIEW',
        '-d',
        deviceUrl,
        BROWSER_PACKAGE,
      ));
    }

    let lastError: unknown;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      let browser: Browser | undefined;
      try {
        browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
        const context = browser.contexts()[0];
        const pages = context?.pages() ?? [];
        const page = SHOULD_LAUNCH
          ? pages.find((candidate) => {
            const marker = new URL(deviceUrl).searchParams.get('__android_e2e');
            return marker && new URL(candidate.url()).searchParams.get('__android_e2e') === marker;
          })
          : pages.length === 1 ? pages[0] : undefined;
        if (!page) {
          throw new Error(SHOULD_LAUNCH
            ? 'The foreground Android CDP target is not ready'
            : `Expected one WebView CDP target without launch, found ${pages.length}`);
        }
        return { browser, page, port };
      } catch (error) {
        lastError = error;
        await browser?.close().catch(() => undefined);
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
    throw lastError;
  } catch (error) {
    await runCommand(
      ADB_PATH,
      adbArgs(serial, 'forward', '--remove', `tcp:${port}`),
      { allowFailure: true },
    );
    throw error;
  }
}

function validateConfiguration() {
  const positiveFinite = {
    MAX_FRAME_GAP_MS,
    MAX_FIRST_TARGET_MS,
    MAX_VARIANT_FIRST_TARGET_MS,
    MAX_STABLE_MS,
    MAX_COLD_STABLE_MS,
  };
  for (const [name, value] of Object.entries(positiveFinite)) {
    if (!Number.isFinite(value) || value <= 0) {
      throw new Error(`${name} must be a positive finite number`);
    }
  }
  if (
    !Number.isFinite(MAX_GALLERY_MATCH_RATIO)
    || MAX_GALLERY_MATCH_RATIO < 0
    || MAX_GALLERY_MATCH_RATIO > 1
  ) {
    throw new Error('MAX_GALLERY_MATCH_RATIO must be between 0 and 1');
  }
  for (const [name, value] of Object.entries({
    MAX_GALLERY_TILE_BLOCKS,
    MAX_SURFACE_HOLE_BLOCKS,
    ANALYSIS_WIDTH,
    RECORDING_TIME_LIMIT_SECONDS,
  })) {
    if (!Number.isInteger(value) || value < 1) {
      throw new Error(`${name} must be a positive integer`);
    }
  }
  if (RECORDING_TIME_LIMIT_SECONDS > 180) {
    throw new Error('RECORDING_TIME_LIMIT_SECONDS cannot exceed screenrecord\'s 180s limit');
  }
  if (!Number.isInteger(GALLERY_SEED) || GALLERY_SEED < 0 || GALLERY_SEED > 0xffff_ffff) {
    throw new Error('GALLERY_SEED must be an unsigned 32-bit integer');
  }
}

async function main() {
  validateConfiguration();
  await mkdir(ARTIFACT_ROOT, { recursive: true });
  const serial = await resolveSerial();
  const url = new URL(BASE_URL);
  const port = url.port || (url.protocol === 'https:' ? '443' : '80');
  const usesAdbReverse = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  const reverseEndpoint = `tcp:${port}`;
  let ownsReverse = false;
  if (usesAdbReverse) {
    const reverseList = await runCommand(ADB_PATH, adbArgs(serial, 'reverse', '--list'));
    const existingReverse = reverseList.stdout
      .toString('utf8')
      .split('\n')
      .map((line) => line.trim().split(/\s+/u).slice(-2))
      .find(([local]) => local === reverseEndpoint);
    if (existingReverse && existingReverse[1] !== reverseEndpoint) {
      throw new Error(
        `Refusing to replace existing Android reverse ${existingReverse.join(' ')}`,
      );
    }
    if (!existingReverse) {
      await runCommand(
        ADB_PATH,
        adbArgs(serial, 'reverse', reverseEndpoint, reverseEndpoint),
      );
      ownsReverse = true;
    }
  }
  const removeOwnedReverse = async () => {
    if (!ownsReverse) return;
    await runCommand(
      ADB_PATH,
      adbArgs(serial, 'reverse', '--remove', reverseEndpoint),
      { allowFailure: true },
    );
    ownsReverse = false;
  };
  const deviceUrl = new URL('/v53', url);
  if (usesAdbReverse) deviceUrl.hostname = '127.0.0.1';
  deviceUrl.searchParams.set('__android_e2e', String(Date.now()));
  let connection: Awaited<ReturnType<typeof connectToPage>>;
  try {
    connection = await connectToPage(serial, deviceUrl.toString());
  } catch (error) {
    await removeOwnedReverse();
    throw error;
  }
  const { browser, page, port: forwardedPort } = connection;
  let inputSession: CDPSession;
  try {
    const originalTheme = await page.evaluate(() => (
      document.documentElement.getAttribute('data-theme')
    ));
    await page.addInitScript(({ seed, themeToRestore }) => {
      const gallerySeedKey = Symbol.for('daoyuan.gallery.shuffle-seed');
      const originalGallerySeed = Object.getOwnPropertyDescriptor(document, gallerySeedKey);
      const applyControlledTheme = () => {
        if (document.documentElement.getAttribute('data-theme') !== 'light') {
          document.documentElement.setAttribute('data-theme', 'light');
        }
      };
      applyControlledTheme();
      const observer = new MutationObserver(applyControlledTheme);
      observer.observe(document.documentElement, {
        attributeFilter: ['data-theme'],
        attributes: true,
      });
      Reflect.set(window, Symbol.for('daoyuan.android-e2e.restore-state'), () => {
        observer.disconnect();
        if (themeToRestore === null) {
          document.documentElement.removeAttribute('data-theme');
        } else {
          document.documentElement.setAttribute('data-theme', themeToRestore);
        }
        if (originalGallerySeed) {
          Object.defineProperty(document, gallerySeedKey, originalGallerySeed);
        } else {
          Reflect.deleteProperty(document, gallerySeedKey);
        }
      });
      Object.defineProperty(document, gallerySeedKey, {
        configurable: true,
        enumerable: false,
        value: seed,
        writable: false,
      });
    }, { seed: GALLERY_SEED, themeToRestore: originalTheme });
    inputSession = await page.context().newCDPSession(page);
  } catch (error) {
    if (SHOULD_LAUNCH) await page.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
    await runCommand(
      ADB_PATH,
      adbArgs(serial, 'forward', '--remove', `tcp:${forwardedPort}`),
      { allowFailure: true },
    );
    await removeOwnedReverse();
    throw error;
  }
  const videoPath = join(ARTIFACT_ROOT, 'android-display.mp4');
  let recording: Awaited<ReturnType<typeof startRecording>> | undefined;
  let blockColdPortraitRequests = false;
  let rewriteColdPortraitRequests = false;
  let initialPortraitFingerprint = '';
  const blockedColdRequestIds = new Set<string>();
  const blockedColdRequestUrls = new Set<string>();
  const allowedBackingRequestUrls = new Set<string>();
  const rewrittenColdRequestUrls = new Set<string>();
  const interceptionErrors: string[] = [];
  const pendingInterceptions = new Set<Promise<void>>();
  let fetchInterceptionEnabled = false;
  const waitForInterceptions = async () => {
    while (pendingInterceptions.size > 0) {
      await Promise.all([...pendingInterceptions]);
    }
  };
  inputSession.on('Fetch.requestPaused', (event) => {
    if (!fetchInterceptionEnabled) return;
    const handling = (async () => {
      const requestUrl = event.request.url;
      const isRawPortrait = isRawPortraitRequest(requestUrl);
      const isInitialPortrait = initialPortraitFingerprint
        && requestUrl.toLowerCase().includes(initialPortraitFingerprint);
      if (blockColdPortraitRequests && isRawPortrait && !isInitialPortrait) {
        blockedColdRequestIds.add(event.requestId);
        blockedColdRequestUrls.add(requestUrl);
        await inputSession.send('Fetch.failRequest', {
          requestId: event.requestId,
          errorReason: 'BlockedByClient',
        });
        return;
      }
      if (rewriteColdPortraitRequests && isRawPortrait && !isInitialPortrait) {
        const rewrittenUrl = new URL(requestUrl);
        rewrittenUrl.searchParams.set('__daoyuan_android_cold', RUN_ID);
        rewrittenColdRequestUrls.add(requestUrl);
        await inputSession.send('Fetch.continueRequest', {
          requestId: event.requestId,
          url: rewrittenUrl.toString(),
        });
        return;
      }
      if (blockColdPortraitRequests && isOptimizedPortraitBackingRequest(requestUrl)) {
        allowedBackingRequestUrls.add(requestUrl);
      }
      await inputSession.send('Fetch.continueRequest', { requestId: event.requestId });
    })().catch((error: unknown) => {
      interceptionErrors.push(error instanceof Error ? error.message : String(error));
    }).finally(() => {
      pendingInterceptions.delete(handling);
    });
    pendingInterceptions.add(handling);
  });

  try {
    const [androidRelease, androidSdk, androidModel, packageDump, cdpVersion] = await Promise.all([
      runCommand(ADB_PATH, adbArgs(serial, 'shell', 'getprop', 'ro.build.version.release')),
      runCommand(ADB_PATH, adbArgs(serial, 'shell', 'getprop', 'ro.build.version.sdk')),
      runCommand(ADB_PATH, adbArgs(serial, 'shell', 'getprop', 'ro.product.model')),
      runCommand(ADB_PATH, adbArgs(serial, 'shell', 'dumpsys', 'package', BROWSER_PACKAGE)),
      inputSession.send('Browser.getVersion'),
    ]);
    const browserPackageVersion = packageDump.stdout
      .toString('utf8')
      .match(/^\s*versionName=(\S+)/mu)?.[1] ?? null;
    const runtimeEnvironment = {
      android: {
        model: androidModel.stdout.toString('utf8').trim(),
        release: androidRelease.stdout.toString('utf8').trim(),
        sdk: androidSdk.stdout.toString('utf8').trim(),
      },
      browserPackageVersion,
      cdp: cdpVersion,
      playwrightBrowserVersion: browser.version(),
    };
    await inputSession.send('Network.enable');
    const characterTarget = await characterLink(page, deviceUrl.toString());
    initialPortraitFingerprint = characterTarget.initialPortraitFingerprint.toLowerCase();
    const galleryMapping = await captureDisplayMapping(serial, page);
    const analysisSize = analysisSizeForDisplay({
      width: galleryMapping.pageOffset.pageWidth,
      height: galleryMapping.pageOffset.displayHeight,
    }, ANALYSIS_WIDTH);
    const galleryPath = join(ARTIFACT_ROOT, 'reference-gallery.png');
    await downscaleReference(galleryMapping.displayPng, galleryPath, analysisSize);
    blockColdPortraitRequests = true;
    fetchInterceptionEnabled = true;
    await inputSession.send('Fetch.enable', {
      patterns: [{
        urlPattern: '*characters*images*',
        resourceType: 'Image',
        requestStage: 'Request',
      }],
    });

    await mountActionMarker(page);
    recording = await startRecording(serial);
    const recordingStartedAt = recording.startedAt;
    const recordingProcessId = recording.processId;
    const remoteRecordingPath = recording.remotePath;
    const dialog = await openCharacterModal(page, characterTarget.link);
    const modalMappingCapture = await captureDisplayMapping(serial, page);
    const baselineMapping = {
      pageOffset: modalMappingCapture.pageOffset,
      viewport: modalMappingCapture.viewport,
    };
    const pageShape = await page.evaluate(() => ({
      innerHeight: window.innerHeight,
      innerWidth: window.innerWidth,
      mobileBreakpoint: window.matchMedia('(max-width: 45rem)').matches,
      portraitOrientation: window.innerHeight > window.innerWidth,
    }));
    if (!pageShape.mobileBreakpoint || !pageShape.portraitOrientation) {
      throw new Error(`Android modal E2E requires a portrait mobile viewport: ${JSON.stringify(pageShape)}`);
    }
    const dimmedGalleryPng = await captureDimmedGalleryReference(serial, page, dialog);
    const dimmedGalleryPath = join(ARTIFACT_ROOT, 'reference-gallery-dimmed.png');
    const galleryReference = await downscaleReference(
      dimmedGalleryPng,
      dimmedGalleryPath,
      analysisSize,
    );
    const portraitGroup = dialog.getByRole('group', { name: 'Switch portrait' });
    const portraits = portraitGroup.getByRole('button', { name: /^portrait \d+$/u });
    const portraitCount = await portraits.count();
    if (portraitCount <= 4) {
      throw new Error(`${CHARACTER_NAME} needs more than four portraits for the vertical-rail E2E`);
    }
    const targetIndex = Math.min(2, portraitCount - 1);
    const targetPortrait = portraitGroup
      .getByRole('button', { name: `portrait ${targetIndex + 1}` });
    const firstPortrait = portraitGroup.getByRole('button', { name: "portrait 1" });
    const initialReference = await referenceForCurrentState(
      serial,
      page,
      dialog,
      'initial',
      baselineMapping,
      analysisSize,
    );
    await expect.poll(
      () => blockedColdRequestUrls.size,
      { message: 'Expected the non-initial full portrait warmup to be blocked', timeout: 3_000 },
    ).toBeGreaterThanOrEqual(targetIndex);
    await expect.poll(
      () => allowedBackingRequestUrls.size,
      { message: 'Expected target thumbnail backing to remain available', timeout: 10_000 },
    ).toBeGreaterThan(targetIndex);
    await waitForInterceptions();
    if (interceptionErrors.length > 0) {
      throw new Error(`Cold request interception failed: ${interceptionErrors.join('; ')}`);
    }
    const blockedBeforeFirstAction = new Set(blockedColdRequestUrls);
    const allowedBackingBeforeFirstAction = new Set(allowedBackingRequestUrls);
    const decodedBackingsBeforeFirstAction = await decodeBackingResourcesBeforeInput(
      page,
      [...allowedBackingBeforeFirstAction],
    );
    await waitForInterceptions();
    let previousReference = initialReference;
    const actions: RecordedAction[] = [];

    const runAction = async (
      label: string,
      markerTarget: Locator,
      action: () => Promise<void>,
      options: {
        afterCommit?: (
          presentedImage: RecordedAction['presentedImageAtCommit'],
        ) => Promise<void>;
        beforeMeasuredAction?: () => Promise<void>;
      } = {},
    ) => {
      const markerColor = ACTION_MARKER_COLORS[actions.length];
      if (!markerColor) throw new Error('Missing Android action marker color');
      const actionMapping = await captureDisplayMapping(serial, page);
      assertStableDisplayMapping(baselineMapping, actionMapping, `${label} input`);
      const markerBounds = mapCssBoxToAnalysis(
        { x: 1, y: 1, width: 16, height: 16 },
        actionMapping.viewport,
        actionMapping.pageOffset,
        analysisSize,
      );
      // PNG screencap briefly competes with rendering on Android. Let that
      // diagnostic work drain before measuring the user input it precedes.
      await page.waitForTimeout(POST_MAPPING_CAPTURE_SETTLE_MS);
      await options.beforeMeasuredAction?.();
      await armActionMarker(markerTarget, markerColor);
      const actionAtMs = performance.now();
      let presentedImageAtCommit: RecordedAction['presentedImageAtCommit'] = {
        complete: false,
        naturalWidth: 0,
        source: null,
      };
      try {
        await action();
        presentedImageAtCommit = await dialog
          .getByRole('img', { name: CHARACTER_NAME })
          .evaluate((image) => {
            const element = image as HTMLImageElement;
            return {
              complete: element.complete,
              naturalWidth: element.naturalWidth,
              source: element.currentSrc || element.src || null,
            };
          });
        await options.afterCommit?.(presentedImageAtCommit);
        await page.waitForTimeout(ACTION_MARKER_HOLD_MS);
      } finally {
        await resetActionMarker(page);
      }
      // Capture the endpoint only after the decorative tap preview has
      // actually unmounted; fixed delays can include its fallback path.
      await waitForTapPreviewToSettle(dialog);
      const targetReference = await referenceForCurrentState(
        serial,
        page,
        dialog,
        label,
        baselineMapping,
        analysisSize,
      );
      actions.push({
        actionAtMs,
        label,
        markerBounds,
        markerColor,
        presentedImageAtCommit,
        oldReference: previousReference,
        targetReference,
      });
      previousReference = targetReference;
      await page.waitForTimeout(200);
    };

    await runAction(`index-${targetIndex + 1}-cold-original`, targetPortrait, async () => {
      blockColdPortraitRequests = false;
      rewriteColdPortraitRequests = true;
      const target = targetPortrait;
      await tapLocator(inputSession, target);
      await expect(target).toHaveAttribute('aria-pressed', 'true');
    }, { afterCommit: async (presentedImage) => {
      const presentedFingerprint = presentedImage.source
        ?.match(/\.image\.([a-f\d]+)\.webp/iu)?.[1]?.toLowerCase();
      if (
        !presentedImage.complete
        || presentedImage.naturalWidth <= 0
        || !presentedImage.source
        || !presentedFingerprint
        || !isOptimizedPortraitBackingRequest(presentedImage.source)
      ) {
        throw new Error(`Cold target backing was not decoded at input commit: ${JSON.stringify(presentedImage)}`);
      }
      await expect.poll(
        () => [...rewrittenColdRequestUrls].some((requestUrl) => (
          requestUrl.toLowerCase().includes(presentedFingerprint)
        )),
        {
          message: 'Expected the post-input full portrait request to bypass cache',
          timeout: 3_000,
        },
      ).toBe(true);
      rewriteColdPortraitRequests = false;
      fetchInterceptionEnabled = false;
      await waitForInterceptions();
      await inputSession.send('Fetch.disable');
      await waitForInterceptions();
      if (interceptionErrors.length > 0) {
        throw new Error(`Cold request interception failed: ${interceptionErrors.join('; ')}`);
      }
    } });
    const coldTargetRawSource = actions[0]?.targetReference.source;
    if (!coldTargetRawSource || !isRawPortraitRequest(coldTargetRawSource)) {
      throw new Error('Cold action did not finish on a decoded raw portrait source');
    }
    if (!blockedBeforeFirstAction.has(coldTargetRawSource)) {
      throw new Error(`Cold target was not blocked before input: ${coldTargetRawSource}`);
    }
    if (!rewrittenColdRequestUrls.has(coldTargetRawSource)) {
      throw new Error(`Cold target did not bypass cache after input: ${coldTargetRawSource}`);
    }
    const coldTargetFingerprint = coldTargetRawSource
      .match(/\.image\.([a-f\d]+)\.webp/iu)?.[1]?.toLowerCase();
    if (!coldTargetFingerprint) {
      throw new Error(`Cannot identify the cold target fingerprint: ${coldTargetRawSource}`);
    }
    const coldTargetReference = actions[0]?.targetReference;
    if (!coldTargetReference) throw new Error('Cold action is missing its final display reference');
    const resizeExercise = {
      dialogHeightRatio: relativeHeightDifference(initialReference.bounds, coldTargetReference.bounds),
      mediaHeightRatio: relativeHeightDifference(
        initialReference.imageBounds,
        coldTargetReference.imageBounds,
      ),
    };
    const targetBackingWasAllowed = [...allowedBackingBeforeFirstAction].some((requestUrl) => (
      requestUrl.toLowerCase().includes(coldTargetFingerprint)
    ));
    const targetBackingDecodedBeforeInput = decodedBackingsBeforeFirstAction.find((result) => (
      result.complete
      && result.naturalWidth > 0
      && result.source.toLowerCase().includes(coldTargetFingerprint)
      && isOptimizedPortraitBackingRequest(result.source)
    ));
    const targetBackingAtCommit = actions[0]?.presentedImageAtCommit;
    const targetBackingWasDecodedAtCommit = Boolean(
      targetBackingAtCommit?.complete
      && targetBackingAtCommit.naturalWidth > 0
      && targetBackingAtCommit.source?.toLowerCase().includes(coldTargetFingerprint)
      && isOptimizedPortraitBackingRequest(targetBackingAtCommit.source)
    );
    if (
      !targetBackingWasAllowed
      || !targetBackingDecodedBeforeInput
      || !targetBackingWasDecodedAtCommit
    ) {
      throw new Error(`Cold target thumbnail backing proof failed: ${JSON.stringify({
        targetBackingWasAllowed,
        targetBackingDecodedBeforeInput,
        targetBackingWasDecodedAtCommit,
        targetBackingAtCommit,
        coldTargetFingerprint,
        allowedBackingBeforeFirstAction: [...allowedBackingBeforeFirstAction],
      })}`);
    }

    const variant = dialog.getByRole('switch', { name: /Use (female|special) portrait/u });
    if (await variant.count()) {
      await runAction('variant-from-nonfirst', variant, async () => {
        const checked = await variant.getAttribute('aria-checked');
        await tapLocator(inputSession, variant);
        await expect(variant).not.toHaveAttribute('aria-checked', checked ?? 'false');
      });
      await runAction('variant-return', variant, async () => {
        const checked = await variant.getAttribute('aria-checked');
        await tapLocator(inputSession, variant);
        await expect(variant).not.toHaveAttribute('aria-checked', checked ?? 'false');
      });
    } else {
      await runAction('index-1-cold-return', firstPortrait, async () => {
        await tapLocator(inputSession, firstPortrait);
        await expect(firstPortrait).toHaveAttribute('aria-pressed', 'true');
      });
    }

    await runAction(`index-${targetIndex + 1}-warm`, targetPortrait, async () => {
      await tapLocator(inputSession, targetPortrait);
      await expect(targetPortrait).toHaveAttribute('aria-pressed', 'true');
    });
    await runAction('index-1-warm-return', firstPortrait, async () => {
      await tapLocator(inputSession, firstPortrait);
      await expect(firstPortrait).toHaveAttribute('aria-pressed', 'true');
    });

    await runAction('rapid-index-final', targetPortrait, async () => {
      await tapLocator(inputSession, targetPortrait);
      await expect(targetPortrait).toHaveAttribute('aria-pressed', 'true');
    }, {
      beforeMeasuredAction: async () => {
        await tapLocator(inputSession, targetPortrait);
        await page.waitForTimeout(40);
        await tapLocator(inputSession, firstPortrait);
        await page.waitForTimeout(40);
      },
    });

    await recording.stop();
    recording = undefined;
    await runCommand(
      ADB_PATH,
      adbArgs(serial, 'pull', remoteRecordingPath, videoPath),
    );
    await runCommand(
      ADB_PATH,
      adbArgs(serial, 'shell', 'rm', '-f', remoteRecordingPath),
      { allowFailure: true },
    );
    const extractedVideo = await extractVideoFrames(videoPath, analysisSize);
    const recordingSize = extractedVideo.sourceSize;
    const displayCaptureSize = {
      width: galleryMapping.pageOffset.pageWidth,
      height: galleryMapping.pageOffset.displayHeight,
    };
    if (
      recordingSize.width !== displayCaptureSize.width
      || recordingSize.height !== displayCaptureSize.height
    ) {
      throw new Error(`Native screenrecord size does not match the final display: ${JSON.stringify({
        displayCaptureSize,
        recordingSize,
      })}`);
    }
    const frames = extractedVideo.frames;
    const metrics = await Promise.all(actions.map((action) => analyzeSwitch(
      action,
      frames,
      galleryReference,
      recordingStartedAt,
    )));
    await waitForInterceptions();
    const failures: string[] = [];
    if (interceptionErrors.length > 0) {
      failures.push(`cold request interception: ${interceptionErrors.join('; ')}`);
    }
    if (
      resizeExercise.dialogHeightRatio < MIN_RESIZE_HEIGHT_RATIO
      || resizeExercise.mediaHeightRatio < MIN_RESIZE_HEIGHT_RATIO
    ) {
      failures.push(`portrait resize was not meaningfully exercised: ${JSON.stringify(resizeExercise)}`);
    }
    for (const sample of metrics) {
      if (sample.discriminatingPixelRatio <= 0.2) {
        failures.push(`${sample.label}: insufficient dynamic reference pixels`);
      }
      if (!sample.markerDetected) {
        failures.push(`${sample.label}: input marker was not detected in final display video`);
      }
      const firstTargetLimit = sample.label.startsWith('variant')
        ? MAX_VARIANT_FIRST_TARGET_MS
        : MAX_FIRST_TARGET_MS;
      if (sample.firstTargetMs === null || sample.firstTargetMs > firstTargetLimit) {
        failures.push(`${sample.label}: first target ${sample.firstTargetMs ?? 'missing'}ms`);
      }
      const stableLimit = sample.label.includes('cold-original')
        ? MAX_COLD_STABLE_MS
        : MAX_STABLE_MS;
      if (sample.stableMs === null || sample.stableMs > stableLimit) {
        failures.push(`${sample.label}: stable ${sample.stableMs ?? 'missing'}ms`);
      }
      if (sample.maxFrameGapMs > MAX_FRAME_GAP_MS) {
        failures.push(`${sample.label}: frame gap ${sample.maxFrameGapMs.toFixed(3)}ms`);
      }
      if (sample.maxGalleryMatchRatio > MAX_GALLERY_MATCH_RATIO) {
        failures.push(
          `${sample.label}: Gallery match ${sample.maxGalleryMatchRatio.toFixed(4)}`,
        );
      }
      if (sample.maxGalleryTileBlockCount > MAX_GALLERY_TILE_BLOCKS) {
        failures.push(
          `${sample.label}: Gallery tile spans ${sample.maxGalleryTileBlockCount} blocks`,
        );
      }
      if (sample.maxSurfaceHoleBlockCount > MAX_SURFACE_HOLE_BLOCKS) {
        failures.push(
          `${sample.label}: stable modal surface hole spans ${sample.maxSurfaceHoleBlockCount} blocks`,
        );
      }
      if (!sample.galleryCoverage.sufficient) {
        failures.push(
          `${sample.label}: insufficient Gallery classifier coverage ${sample.galleryCoverage.candidatePixelRatio.toFixed(4)}`,
        );
      }
      if (!sample.stableSurfaceCoverage.sufficient) {
        failures.push(
          `${sample.label}: insufficient stable-surface classifier coverage ${sample.stableSurfaceCoverage.candidatePixelRatio.toFixed(4)}`,
        );
      }
      if (sample.worstFrame) {
        await copyFile(
          sample.worstFrame,
          join(ARTIFACT_ROOT, `worst-${sample.label}-${basename(sample.worstFrame)}`),
        );
      }
    }
    const report = {
      environment: {
        serial,
        character: CHARACTER_NAME,
        browserPackage: BROWSER_PACKAGE,
        runtime: runtimeEnvironment,
        devtoolsSocket: DEVTOOLS_SOCKET,
        gallerySeed: GALLERY_SEED,
        controlledTheme: 'light',
        forwardedPort,
        deviceUrl: deviceUrl.toString(),
        pageOffset: baselineMapping.pageOffset,
        viewport: baselineMapping.viewport,
        pageShape,
        display: {
          width: baselineMapping.pageOffset.pageWidth,
          height: baselineMapping.pageOffset.displayHeight,
        },
        recordingSize,
        analysisSize,
        recordingProcessId,
        recordingTimeLimitSeconds: RECORDING_TIME_LIMIT_SECONDS,
        resizeExercise,
        controlledColdOriginal: {
          initialPortraitFingerprint,
          blockedWarmupRequestCount: blockedColdRequestIds.size,
          blockedRawPortraitUrls: [...blockedColdRequestUrls],
          cacheBypassedRawPortraitUrls: [...rewrittenColdRequestUrls],
          allowedBackingRequestCount: allowedBackingRequestUrls.size,
          allowedBackingRequestUrls: [...allowedBackingRequestUrls],
          coldTargetRawSource,
          targetWasBlockedBeforeInput: blockedBeforeFirstAction.has(coldTargetRawSource),
          targetBackingWasRequestedBeforeInput: targetBackingWasAllowed,
          decodedBackingCountBeforeInput: decodedBackingsBeforeFirstAction.filter((result) => (
            result.complete && result.naturalWidth > 0
          )).length,
          targetBackingDecodedBeforeInput,
          targetBackingWasDecodedBeforeInput: Boolean(targetBackingDecodedBeforeInput),
          targetBackingWasDecodedAtCommit,
          interceptionErrors,
        },
      },
      thresholds: {
        maxFrameGapMs: MAX_FRAME_GAP_MS,
        maxFirstTargetMs: MAX_FIRST_TARGET_MS,
        maxVariantFirstTargetMs: MAX_VARIANT_FIRST_TARGET_MS,
        maxStableMs: MAX_STABLE_MS,
        maxColdStableMs: MAX_COLD_STABLE_MS,
        maxGalleryMatchRatio: MAX_GALLERY_MATCH_RATIO,
        maxGalleryTileBlocks: MAX_GALLERY_TILE_BLOCKS,
        maxSurfaceHoleBlocks: MAX_SURFACE_HOLE_BLOCKS,
        stableFinalMatchRatio: STABLE_FINAL_MATCH_RATIO,
        stableTargetFeatureRatio: STABLE_TARGET_FEATURE_RATIO,
        stableSampleCount: STABLE_SAMPLE_COUNT,
        minResizeHeightRatio: MIN_RESIZE_HEIGHT_RATIO,
        maxDisplayMappingDriftPx: MAX_DISPLAY_MAPPING_DRIFT_PX,
        postMappingCaptureSettleMs: POST_MAPPING_CAPTURE_SETTLE_MS,
      },
      metrics,
      failures,
      artifacts: ARTIFACT_ROOT,
    };
    await writeFile(
      join(ARTIFACT_ROOT, 'metrics.json'),
      JSON.stringify(report, null, 2),
    );
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    if (failures.length > 0) {
      throw new Error(`Android final-display E2E failed; artifacts: ${ARTIFACT_ROOT}`);
    }
  } finally {
    if (recording) await recording.stop().catch(() => undefined);
    await runCommand(
      ADB_PATH,
      adbArgs(serial, 'shell', 'rm', '-f', REMOTE_RECORDING),
      { allowFailure: true },
    );
    await inputSession.send('Fetch.disable').catch(() => undefined);
    await inputSession.detach().catch(() => undefined);
    await unmountActionMarker(page).catch(() => undefined);
    await page.evaluate(() => {
      Reflect.deleteProperty(
        window,
        Symbol.for('daoyuan.android-e2e.decoded-portrait-backings'),
      );
    }).catch(() => undefined);
    await page.evaluate(() => {
      const key = Symbol.for('daoyuan.android-e2e.restore-state');
      const restore = Reflect.get(window, key) as (() => void) | undefined;
      restore?.();
      Reflect.deleteProperty(window, key);
    }).catch(() => undefined);
    if (SHOULD_LAUNCH) await page.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
    await runCommand(
      ADB_PATH,
      adbArgs(serial, 'forward', '--remove', `tcp:${forwardedPort}`),
      { allowFailure: true },
    );
    await removeOwnedReverse();
  }
}

await main();
