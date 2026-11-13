export type PixelBox = Readonly<{
  x: number;
  y: number;
  width: number;
  height: number;
}>;

export type PixelSize = Readonly<{
  width: number;
  height: number;
}>;

export type PixelFrame = Readonly<{
  data: Uint8Array;
  width: number;
  height: number;
  channels: number;
}>;

export type PixelBlock = Readonly<{
  x: number;
  y: number;
  indexes: readonly number[];
}>;

type BlockClassifierOptions = Readonly<{
  blockSize?: number;
  maxConnectedBlocks?: number;
  minimumBlockSampleRatio?: number;
  minimumMatchedPixelRatio?: number;
  pixelTolerance?: number;
}>;

type CandidateOptions = Readonly<{
  oldReference: PixelFrame;
  targetReference: PixelFrame;
  bounds: PixelBox;
  excludedBounds?: readonly PixelBox[];
}>;

export type DetectionCoverage = Readonly<{
  candidateBlockCount: number;
  candidatePixelCount: number;
  candidatePixelRatio: number;
  eligiblePixelCount: number;
  sufficient: boolean;
}>;

const DEFAULT_BLOCK_SIZE = 12;
const DEFAULT_MAX_CONNECTED_BLOCKS = 3;
const DEFAULT_MINIMUM_BLOCK_SAMPLE_RATIO = 0.4;
const DEFAULT_MINIMUM_MATCHED_PIXEL_RATIO = 0.3;
const DEFAULT_PIXEL_TOLERANCE = 24;

export function analysisSizeForDisplay(
  display: PixelSize,
  maximumWidth: number,
): PixelSize {
  const width = Math.min(maximumWidth, display.width);
  const height = Math.max(
    2,
    Math.round(display.height * width / display.width / 2) * 2,
  );
  return { width, height };
}

export function scalePixelBox(
  box: PixelBox,
  source: PixelSize,
  target: PixelSize,
): PixelBox {
  const scaleX = target.width / source.width;
  const scaleY = target.height / source.height;
  return {
    x: box.x * scaleX,
    y: box.y * scaleY,
    width: box.width * scaleX,
    height: box.height * scaleY,
  };
}

export function evaluateDetectionCoverage(options: Readonly<{
  candidateBlockCount: number;
  candidatePixelCount: number;
  eligiblePixelCount: number;
  minimumCandidateBlocks?: number;
  minimumCandidatePixelRatio?: number;
}>): DetectionCoverage {
  const {
    candidateBlockCount,
    candidatePixelCount,
    eligiblePixelCount,
    minimumCandidateBlocks = 16,
    minimumCandidatePixelRatio = 0.15,
  } = options;
  const candidatePixelRatio = eligiblePixelCount > 0
    ? candidatePixelCount / eligiblePixelCount
    : 0;
  return {
    candidateBlockCount,
    candidatePixelCount,
    candidatePixelRatio,
    eligiblePixelCount,
    sufficient: eligiblePixelCount > 0
      && candidateBlockCount >= minimumCandidateBlocks
      && candidatePixelRatio >= minimumCandidatePixelRatio,
  };
}

export function eligiblePixelCount(options: Readonly<{
  frame: PixelFrame;
  bounds: PixelBox;
  excludedBounds?: readonly PixelBox[];
}>) {
  const { frame, bounds, excludedBounds = [] } = options;
  return pixelIndexes(frame, bounds).filter((index) => {
    const point = pixelCoordinates(frame, index);
    return !excludedBounds.some((box) => boxContains(box, point));
  }).length;
}

/** Largest RGB channel difference between the same pixel of two frames. */
export function colorDistance(left: PixelFrame, right: PixelFrame, pixelIndex: number) {
  const leftOffset = pixelIndex * left.channels;
  const rightOffset = pixelIndex * right.channels;
  return Math.max(
    Math.abs(left.data[leftOffset]! - right.data[rightOffset]!),
    Math.abs(left.data[leftOffset + 1]! - right.data[rightOffset + 1]!),
    Math.abs(left.data[leftOffset + 2]! - right.data[rightOffset + 2]!),
  );
}

function assertCompatibleFrames(frames: readonly PixelFrame[]) {
  const [first, ...rest] = frames;
  if (!first || first.channels < 3) throw new Error('Pixel frames require RGB channels');
  if (rest.some((frame) => (
    frame.width !== first.width
    || frame.height !== first.height
    || frame.channels < 3
  ))) {
    throw new Error('Pixel frames must share dimensions and RGB channels');
  }
}

function pixelCoordinates(frame: PixelFrame, pixelIndex: number) {
  return {
    x: pixelIndex % frame.width,
    y: Math.floor(pixelIndex / frame.width),
  };
}

function boxContains(box: PixelBox, point: { x: number; y: number }) {
  return point.x >= box.x
    && point.x < box.x + box.width
    && point.y >= box.y
    && point.y < box.y + box.height;
}

/** Pixel indexes inside `bounds`, inset by two pixels to avoid anti-aliased edges. */
export function pixelIndexes(frame: PixelFrame, bounds: PixelBox) {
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

function candidateIndexes(
  options: CandidateOptions,
  accepts: (index: number) => boolean,
) {
  const { oldReference, targetReference, bounds, excludedBounds = [] } = options;
  assertCompatibleFrames([oldReference, targetReference]);
  return pixelIndexes(oldReference, bounds).filter((index) => {
    const point = pixelCoordinates(oldReference, index);
    return !excludedBounds.some((box) => boxContains(box, point)) && accepts(index);
  });
}

export function galleryCandidateIndexes(options: CandidateOptions & Readonly<{
  galleryReference: PixelFrame;
  minimumReferenceDistance?: number;
}>) {
  const {
    galleryReference,
    oldReference,
    targetReference,
    minimumReferenceDistance = 40,
  } = options;
  assertCompatibleFrames([galleryReference, oldReference, targetReference]);
  return candidateIndexes(options, (index) => Math.min(
    colorDistance(galleryReference, oldReference, index),
    colorDistance(galleryReference, targetReference, index),
  ) >= minimumReferenceDistance);
}

export function stableSurfaceCandidateIndexes(options: CandidateOptions & Readonly<{
  maximumReferenceDistance?: number;
}>) {
  const {
    oldReference,
    targetReference,
    maximumReferenceDistance = 24,
  } = options;
  return candidateIndexes(
    options,
    (index) => colorDistance(oldReference, targetReference, index) <= maximumReferenceDistance,
  );
}

function pixelBlocks(
  frame: PixelFrame,
  indexes: readonly number[],
  blockSize: number,
  minimumSamples: number,
) {
  const blocks = new Map<string, { x: number; y: number; indexes: number[] }>();
  for (const index of indexes) {
    const { x, y } = pixelCoordinates(frame, index);
    const blockX = Math.floor(x / blockSize);
    const blockY = Math.floor(y / blockSize);
    const key = `${blockX}:${blockY}`;
    const block = blocks.get(key);
    if (block) block.indexes.push(index);
    else blocks.set(key, { x: blockX, y: blockY, indexes: [index] });
  }
  return Array.from(blocks.values()).filter((block) => block.indexes.length >= minimumSamples);
}

function largestConnectedComponent(blocks: readonly PixelBlock[]) {
  const byCoordinate = new Map(blocks.map((block) => [`${block.x}:${block.y}`, block]));
  const remaining = new Set(byCoordinate.keys());
  let largest: PixelBlock[] = [];

  for (const coordinate of byCoordinate.keys()) {
    if (!remaining.delete(coordinate)) continue;
    const queue = [byCoordinate.get(coordinate)!];
    const component: PixelBlock[] = [];
    while (queue.length > 0) {
      const block = queue.shift()!;
      component.push(block);
      for (const [x, y] of [
        [block.x - 1, block.y],
        [block.x + 1, block.y],
        [block.x, block.y - 1],
        [block.x, block.y + 1],
      ]) {
        const adjacent = `${x}:${y}`;
        if (!remaining.delete(adjacent)) continue;
        queue.push(byCoordinate.get(adjacent)!);
      }
    }
    if (component.length > largest.length) largest = component;
  }
  return largest;
}

function classifyConnectedPixels(
  frame: PixelFrame,
  candidatePixelIndexes: readonly number[],
  matches: (index: number, tolerance: number) => boolean,
  options: BlockClassifierOptions,
) {
  const blockSize = options.blockSize ?? DEFAULT_BLOCK_SIZE;
  const maxConnectedBlocks = options.maxConnectedBlocks ?? DEFAULT_MAX_CONNECTED_BLOCKS;
  const minimumBlockSampleRatio = options.minimumBlockSampleRatio
    ?? DEFAULT_MINIMUM_BLOCK_SAMPLE_RATIO;
  const minimumMatchedPixelRatio = options.minimumMatchedPixelRatio
    ?? DEFAULT_MINIMUM_MATCHED_PIXEL_RATIO;
  const pixelTolerance = options.pixelTolerance ?? DEFAULT_PIXEL_TOLERANCE;
  const minimumBlockSamples = blockSize * blockSize * minimumBlockSampleRatio;
  const minimumMatchedPixels = blockSize * blockSize * minimumMatchedPixelRatio;
  const blocks = pixelBlocks(
    frame,
    candidatePixelIndexes,
    blockSize,
    minimumBlockSamples,
  );
  const matchingBlocks = blocks.filter((block) => {
    const matchedPixels = block.indexes.filter((index) => matches(index, pixelTolerance)).length;
    return matchedPixels / block.indexes.length >= 0.55
      && matchedPixels >= minimumMatchedPixels;
  });
  const matchedBlocks = largestConnectedComponent(matchingBlocks);
  return {
    candidateBlockCount: blocks.length,
    matchedBlockCount: matchedBlocks.length,
    matchedBlocks,
    exposed: matchedBlocks.length > maxConnectedBlocks,
  };
}

export function classifyGalleryExposure(options: Readonly<{
  frame: PixelFrame;
  galleryReference: PixelFrame;
  oldReference: PixelFrame;
  targetReference: PixelFrame;
  candidatePixelIndexes: readonly number[];
  maxMatchRatio?: number;
  minimumDominanceMargin?: number;
}> & BlockClassifierOptions) {
  const {
    frame,
    galleryReference,
    oldReference,
    targetReference,
    candidatePixelIndexes,
    maxMatchRatio = 0.08,
    minimumDominanceMargin = 8,
  } = options;
  assertCompatibleFrames([frame, galleryReference, oldReference, targetReference]);
  const classification = classifyConnectedPixels(
    frame,
    candidatePixelIndexes,
    (index, tolerance) => {
      const galleryDistance = colorDistance(frame, galleryReference, index);
      return galleryDistance <= tolerance
        && galleryDistance + minimumDominanceMargin < Math.min(
          colorDistance(frame, oldReference, index),
          colorDistance(frame, targetReference, index),
        );
    },
    options,
  );
  const matchRatio = classification.candidateBlockCount === 0
    || classification.matchedBlockCount <= (options.maxConnectedBlocks ?? DEFAULT_MAX_CONNECTED_BLOCKS)
    ? 0
    : classification.matchedBlockCount / classification.candidateBlockCount;
  return {
    ...classification,
    matchRatio,
    exposed: classification.exposed || matchRatio > maxMatchRatio,
  };
}

export function classifyStableSurfaceHole(options: Readonly<{
  frame: PixelFrame;
  oldReference: PixelFrame;
  targetReference: PixelFrame;
  candidatePixelIndexes: readonly number[];
  minimumReferenceDistance?: number;
}> & BlockClassifierOptions) {
  const {
    frame,
    oldReference,
    targetReference,
    candidatePixelIndexes,
    minimumReferenceDistance = 40,
  } = options;
  assertCompatibleFrames([frame, oldReference, targetReference]);
  return classifyConnectedPixels(
    frame,
    candidatePixelIndexes,
    (index) => Math.min(
      colorDistance(frame, oldReference, index),
      colorDistance(frame, targetReference, index),
    ) >= minimumReferenceDistance,
    options,
  );
}
