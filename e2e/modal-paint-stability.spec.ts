import sharp from 'sharp';
import {
  expect,
  test,
  type CDPSession,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';

type Box = NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>;

type RawFrame = {
  data: Buffer;
  width: number;
  height: number;
  channels: number;
};

type GalleryVisibilitySample = {
  timestamp: number;
  visibleLinks: number;
};

type ViewportSize = {
  width: number;
  height: number;
};

const TARGET_NAME = '李铭';
const OPENING_TARGET_NAME = '长孙镜华';
const OPENING_GALLERY_SEED = 173_780;
const MOBILE_VIEWPORT = { width: 390, height: 844 };

async function configureGalleryDocument(page: Page) {
  await page.setViewportSize(MOBILE_VIEWPORT);
  await page.addInitScript((seed) => {
    Object.defineProperty(document, Symbol.for('daoyuan.gallery.shuffle-seed'), {
      configurable: false,
      enumerable: false,
      value: seed,
      writable: false,
    });
  }, OPENING_GALLERY_SEED);
}

async function navigateToGallery(page: Page) {
  await page.goto('/v53');
  const searchButton = page.getByRole('button', { name: '搜索人物' });
  const searchbox = page.getByRole('searchbox', { name: '搜索人物' });
  await searchButton.or(searchbox).first().waitFor({ state: 'visible' });
  return { searchButton, searchbox };
}

async function loadGallery(page: Page) {
  await configureGalleryDocument(page);
  return navigateToGallery(page);
}

async function openingGalleryCharacterLink(page: Page) {
  const galleryLinks = page.getByRole('link', { name: /^查看 .+ 详情$/u });
  await expect(galleryLinks.first()).toBeVisible();
  expect(await galleryLinks.count()).toBeGreaterThan(2);

  const link = page.getByRole('link', {
    name: `查看 ${OPENING_TARGET_NAME} 详情`,
  });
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

  return { link, name: OPENING_TARGET_NAME };
}

async function targetCharacterLink(page: Page) {
  const { searchButton, searchbox } = await loadGallery(page);
  if (await searchButton.isVisible()) await searchButton.click();
  await searchbox.fill(TARGET_NAME);
  await page.waitForURL(`**/v53?q=${encodeURIComponent(TARGET_NAME)}`);

  const link = page
    .getByTestId(`character-card-${TARGET_NAME}`)
    .getByRole('link', { name: `查看 ${TARGET_NAME} 详情` });
  await expect(link).toBeVisible();
  return link;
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

async function captureCurrentFrame(session: CDPSession): Promise<Buffer> {
  let resolveFrame!: (frame: Buffer) => void;
  const frame = new Promise<Buffer>((resolve) => {
    resolveFrame = resolve;
  });
  let settled = false;
  const onFrame = (event: { data: string; sessionId: number }) => {
    void session.send('Page.screencastFrameAck', { sessionId: event.sessionId });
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

async function startGalleryVisibilityProbe(page: Page) {
  await page.evaluate(() => {
    const probeKey = '__daoyuanGalleryVisibilityProbe';
    const samples: GalleryVisibilitySample[] = [];
    let frame = 0;
    let stopped = false;

    const sample = () => {
      const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[aria-label]'))
        .filter((link) => /^查看 .+ 详情$/u.test(link.getAttribute('aria-label') ?? ''));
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
    void session.send('Page.screencastFrameAck', { sessionId: event.sessionId });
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
    // Keep the recorder alive past the final semantic state so compositor
    // frames that arrive late are part of the oracle.
    await page.waitForTimeout(300);
  } finally {
    await session.send('Page.stopScreencast');
    session.off('Page.screencastFrame', onFrame);
  }
  return frames;
}

function colorDistance(
  left: RawFrame,
  right: RawFrame,
  pixelIndex: number,
) {
  const leftOffset = pixelIndex * left.channels;
  const rightOffset = pixelIndex * right.channels;
  return Math.max(
    Math.abs(left.data[leftOffset]! - right.data[rightOffset]!),
    Math.abs(left.data[leftOffset + 1]! - right.data[rightOffset + 1]!),
    Math.abs(left.data[leftOffset + 2]! - right.data[rightOffset + 2]!),
  );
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
) {
  const worstRatio = Math.max(...ratios);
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

test('route modal keeps the Gallery stable through RSC, static assets, and final handoff', async ({
  page,
}, testInfo) => {
  await configureGalleryDocument(page);
  let releaseRouteResponse!: () => void;
  const routeResponseGate = new Promise<void>((resolve) => {
    releaseRouteResponse = resolve;
  });
  let releaseCharacterAssetResponse!: () => void;
  const characterAssetResponseGate = new Promise<void>((resolve) => {
    releaseCharacterAssetResponse = resolve;
  });
  let routeRequestStarted = false;
  let characterAssetRequestsStarted = 0;
  let linksAssetRequestsStarted = 0;
  await page.route('**/v53/characters/**', async (route) => {
    const url = new URL(route.request().url());
    const isOpeningTarget = decodeURIComponent(url.pathname)
      === `/v53/characters/${OPENING_TARGET_NAME}`;
    if (!isOpeningTarget || !url.searchParams.has('_rsc')) {
      await route.continue();
      return;
    }
    routeRequestStarted = true;
    await routeResponseGate;
    await route.continue();
  });
  await page.route('**/_daoyuan/catalog-modal/v53/**', async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.includes('/characters/')) {
      characterAssetRequestsStarted += 1;
      await characterAssetResponseGate;
    } else {
      linksAssetRequestsStarted += 1;
    }
    await route.continue();
  });
  const linksAssetResponseFinished = page.waitForResponse((response) => (
    response.url().includes('/_daoyuan/catalog-modal/v53/links.')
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
    await expect.poll(() => routeRequestStarted).toBe(true);
    await page.waitForTimeout(200);

    const optimisticBounds = await loadingDialog.boundingBox();
    if (!optimisticBounds) throw new Error('Missing optimistic modal bounds');
    const optimisticReference = await captureCurrentFrame(session);
    await page.waitForTimeout(80);
    const optimisticNoiseReference = await captureCurrentFrame(session);

    const assetHandoffFrames = await capturePaintSequence(page, session, async () => {
      releaseRouteResponse();
      await expect.poll(() => characterAssetRequestsStarted).toBeGreaterThan(0);
      await expect.poll(() => linksAssetRequestsStarted).toBeGreaterThan(0);
      await linksAssetResponseFinished;
      await expect(loadingDialog).toBeVisible();
      await page.waitForTimeout(200);
    });

    const assetPendingBounds = await loadingDialog.boundingBox();
    if (!assetPendingBounds) throw new Error('Missing static asset pending modal bounds');
    const assetPendingReference = await captureCurrentFrame(session);
    const galleryVisibleWhilePending = await page
      .getByRole('link', { name: /^查看 .+ 详情$/u })
      .first()
      .isVisible();
    const resolvedDialog = page.getByRole('dialog', { name, exact: true });
    const finalHandoffFrames = await capturePaintSequence(page, session, async () => {
      releaseCharacterAssetResponse();
      await expect(resolvedDialog).toBeVisible();
      await expect(resolvedDialog.getByRole('img', { name })).toBeVisible();
    });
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
    releaseRouteResponse();
    releaseCharacterAssetResponse();
    if (galleryVisibilitySamples.length === 0) {
      await stopGalleryVisibilityProbe(page).catch(() => undefined);
    }
    await session?.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await session?.detach();
  }
});

test('portrait paint never restores a Gallery tile inside the dialog', async ({
  page,
}, testInfo) => {
  const link = await targetCharacterLink(page);
  const session = await page.context().newCDPSession(page);
  try {
    const galleryReference = await captureCurrentFrame(session);
    await link.click();
    const dialog = page.getByRole('dialog', { name: TARGET_NAME, exact: true });
    await expect(dialog).toBeVisible();
    const portraitGroup = dialog.getByRole('group', { name: '切换立绘' });
    const firstPortrait = portraitGroup.getByRole('button', { name: '第 1 张立绘' });
    const thirdPortrait = portraitGroup.getByRole('button', { name: '第 3 张立绘' });

    // Warm both decoded endpoints so the sequence isolates paint/compositing.
    await thirdPortrait.click();
    await expect(thirdPortrait).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(1_300);
    await firstPortrait.click();
    await expect(firstPortrait).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(1_300);

    const initialBounds = await dialog.boundingBox();
    if (!initialBounds) throw new Error('Missing initial modal bounds');
    const initialReference = await captureCurrentFrame(session);
    const frames = await capturePaintSequence(page, session, async () => {
      await thirdPortrait.click();
      await expect(thirdPortrait).toHaveAttribute('aria-pressed', 'true');
      await page.waitForTimeout(500);
    });
    const finalBounds = await dialog.boundingBox();
    if (!finalBounds) throw new Error('Missing final modal bounds');
    const finalReference = await captureCurrentFrame(session);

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
    const interior = interiorPixelIndexes(
      gallery!,
      mapCssBoxToFrame(
        gallery!,
        intersectBoxes(initialBounds, finalBounds),
        viewport,
      ),
    );
    const discriminatingPixels = interior.filter((index) => (
      Math.min(
        colorDistance(gallery!, initial!, index),
        colorDistance(gallery!, final!, index),
      ) >= 48
    ));
    const galleryMatchRatios = sequence.map((frame) => {
      const galleryMatches = discriminatingPixels.filter((index) => (
        colorDistance(frame, gallery!, index) <= 12
      )).length;
      return galleryMatches / discriminatingPixels.length;
    });

    await attachWorstFrame(testInfo, 'portrait-switch', frames, galleryMatchRatios);
    expect(discriminatingPixels.length).toBeGreaterThan(interior.length * 0.2);
    expect(sequence.length).toBeGreaterThan(2);
    expect(Math.max(...galleryMatchRatios)).toBeLessThan(0.08);
    await expect(dialog.getByRole('img', { name: TARGET_NAME })).toBeVisible();
  } finally {
    await session.detach();
  }
});
