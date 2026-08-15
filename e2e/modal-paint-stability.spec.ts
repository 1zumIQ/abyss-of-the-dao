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

const TARGET_NAME = '李铭';
const MOBILE_VIEWPORT = { width: 390, height: 844 };

async function targetCharacterLink(page: Page) {
  await page.setViewportSize(MOBILE_VIEWPORT);
  await page.goto('/v53');
  const searchButton = page.getByRole('button', { name: '搜索人物' });
  const searchbox = page.getByRole('searchbox', { name: '搜索人物' });
  await searchButton.or(searchbox).first().waitFor({ state: 'visible' });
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

test('route modal paint keeps the dimmed Gallery stable through content handoff', async ({
  page,
}, testInfo) => {
  const link = await targetCharacterLink(page);
  let releaseResponse!: () => void;
  const responseGate = new Promise<void>((resolve) => {
    releaseResponse = resolve;
  });
  let targetRequestStarted = false;
  await page.route('**/v53/characters/**', async (route) => {
    const url = new URL(route.request().url());
    if (!url.searchParams.has('_rsc')) {
      await route.continue();
      return;
    }
    targetRequestStarted = true;
    await responseGate;
    await route.continue();
  });

  await link.evaluate((element) => (element as HTMLAnchorElement).click());
  const loadingDialog = page
    .getByRole('dialog')
    .and(page.locator('[aria-busy="true"]'));
  await expect(loadingDialog).toBeVisible();
  await expect.poll(() => targetRequestStarted).toBe(true);
  await page.waitForTimeout(200);

  const loadingBounds = await loadingDialog.boundingBox();
  if (!loadingBounds) throw new Error('Missing optimistic modal bounds');
  const session = await page.context().newCDPSession(page);
  try {
    const loadingReference = await captureCurrentFrame(session);
    const resolvedDialog = page.getByRole('dialog', { name: TARGET_NAME, exact: true });
    const frames = await capturePaintSequence(page, session, async () => {
      releaseResponse();
      await expect(resolvedDialog).toBeVisible();
      await expect(resolvedDialog.getByRole('img', { name: TARGET_NAME })).toBeVisible();
    });
    const finalBounds = await resolvedDialog.boundingBox();
    if (!finalBounds) throw new Error('Missing resolved modal bounds');
    const finalReference = await captureCurrentFrame(session);

    const decoded = await Promise.all([
      loadingReference,
      finalReference,
      ...frames,
    ].map(decodeFrame));
    assertCompatibleFrames(decoded);
    const [loading, final, ...sequence] = decoded;
    const unionBounds = {
      x: Math.min(loadingBounds.x, finalBounds.x),
      y: Math.min(loadingBounds.y, finalBounds.y),
      width: Math.max(
        loadingBounds.x + loadingBounds.width,
        finalBounds.x + finalBounds.width,
      ) - Math.min(loadingBounds.x, finalBounds.x),
      height: Math.max(
        loadingBounds.y + loadingBounds.height,
        finalBounds.y + finalBounds.height,
      ) - Math.min(loadingBounds.y, finalBounds.y),
    };
    const exterior = exteriorPixelIndexes(loading!, unionBounds);
    const referenceNoise = quantile(
      exterior.map((index) => colorDistance(loading!, final!, index)),
      0.99,
    );
    const changedPixelThreshold = Math.max(24, referenceNoise * 2 + 4);
    const unstableRatios = sequence.map((frame) => {
      const unstablePixels = exterior.filter((index) => (
        Math.min(
          colorDistance(frame, loading!, index),
          colorDistance(frame, final!, index),
        ) > changedPixelThreshold
      )).length;
      return unstablePixels / exterior.length;
    });

    await attachWorstFrame(testInfo, 'route-handoff', frames, unstableRatios);
    expect(sequence.length).toBeGreaterThan(2);
    expect(Math.max(...unstableRatios)).toBeLessThan(0.08);
  } finally {
    releaseResponse();
    await session.detach();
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
    const interior = interiorPixelIndexes(
      gallery!,
      intersectBoxes(initialBounds, finalBounds),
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
