import { describe, expect, it } from 'vitest';

import {
  classifyGalleryExposure,
  classifyStableSurfaceHole,
  evaluateDetectionCoverage,
  galleryCandidateIndexes,
  analysisSizeForDisplay,
  scalePixelBox,
  stableSurfaceCandidateIndexes,
  type PixelBox,
  type PixelFrame,
} from '../../../e2e/android/modal-display-analysis';

const FRAME_SIZE = 72;
const FULL_FRAME: PixelBox = { x: 0, y: 0, width: FRAME_SIZE, height: FRAME_SIZE };
const PORTRAIT: PixelBox = { x: 24, y: 24, width: 24, height: 24 };

function solidFrame(color: readonly [number, number, number]): PixelFrame {
  const data = new Uint8Array(FRAME_SIZE * FRAME_SIZE * 4);
  for (let index = 0; index < FRAME_SIZE * FRAME_SIZE; index += 1) {
    const offset = index * 4;
    data[offset] = color[0];
    data[offset + 1] = color[1];
    data[offset + 2] = color[2];
    data[offset + 3] = 255;
  }
  return { data, width: FRAME_SIZE, height: FRAME_SIZE, channels: 4 };
}

function copyBox(target: PixelFrame, source: PixelFrame, box: PixelBox) {
  for (let y = box.y; y < box.y + box.height; y += 1) {
    for (let x = box.x; x < box.x + box.width; x += 1) {
      const index = y * target.width + x;
      const targetOffset = index * target.channels;
      const sourceOffset = index * source.channels;
      target.data.set(
        source.data.subarray(sourceOffset, sourceOffset + 4),
        targetOffset,
      );
    }
  }
}

function references() {
  return {
    gallery: solidFrame([190, 110, 45]),
    oldFrame: solidFrame([28, 32, 38]),
    targetFrame: solidFrame([32, 36, 42]),
  };
}

describe('Android modal display analysis', () => {
  it('keeps odd-height Android displays aligned with screenrecord frames', () => {
    const display = { width: 720, height: 1_582 };
    const analysis = analysisSizeForDisplay(display, 360);
    const mappedDisplay = scalePixelBox(
      { x: 0, y: 0, ...display },
      display,
      analysis,
    );

    expect(analysis.height % 2).toBe(0);
    expect(mappedDisplay.x + mappedDisplay.width).toBeCloseTo(analysis.width);
    expect(mappedDisplay.y + mappedDisplay.height).toBeCloseTo(analysis.height);
  });

  it('fails closed when a display classifier has no meaningful candidate coverage', () => {
    expect(evaluateDetectionCoverage({
      candidateBlockCount: 0,
      candidatePixelCount: 0,
      eligiblePixelCount: 5_000,
    }).sufficient).toBe(false);
    expect(evaluateDetectionCoverage({
      candidateBlockCount: 15,
      candidatePixelCount: 1_000,
      eligiblePixelCount: 5_000,
    }).sufficient).toBe(false);
    expect(evaluateDetectionCoverage({
      candidateBlockCount: 16,
      candidatePixelCount: 1_000,
      eligiblePixelCount: 5_000,
    }).sufficient).toBe(true);
  });

  it('rejects a connected Gallery tile while ignoring sparse three-block noise', () => {
    const { gallery, oldFrame, targetFrame } = references();
    const candidates = galleryCandidateIndexes({
      galleryReference: gallery,
      oldReference: oldFrame,
      targetReference: targetFrame,
      bounds: FULL_FRAME,
      excludedBounds: [PORTRAIT],
    });
    const connectedTile = solidFrame([28, 32, 38]);
    copyBox(connectedTile, gallery, { x: 0, y: 0, width: 72, height: 12 });
    const sparseNoise = solidFrame([28, 32, 38]);
    copyBox(sparseNoise, gallery, { x: 0, y: 0, width: 36, height: 12 });

    expect(classifyGalleryExposure({
      frame: connectedTile,
      galleryReference: gallery,
      oldReference: oldFrame,
      targetReference: targetFrame,
      candidatePixelIndexes: candidates,
      maxConnectedBlocks: 5,
    }).exposed).toBe(true);
    expect(classifyGalleryExposure({
      frame: sparseNoise,
      galleryReference: gallery,
      oldReference: oldFrame,
      targetReference: targetFrame,
      candidatePixelIndexes: candidates,
      maxConnectedBlocks: 5,
    }).exposed).toBe(false);
    expect(classifyGalleryExposure({
      frame: oldFrame,
      galleryReference: gallery,
      oldReference: oldFrame,
      targetReference: targetFrame,
      candidatePixelIndexes: candidates,
      maxConnectedBlocks: 5,
    }).exposed).toBe(false);
  });

  it('rejects a connected hole across otherwise stable modal pixels', () => {
    const { oldFrame, targetFrame } = references();
    const candidates = stableSurfaceCandidateIndexes({
      oldReference: oldFrame,
      targetReference: targetFrame,
      bounds: FULL_FRAME,
      excludedBounds: [PORTRAIT],
    });
    const missingSurface = solidFrame([28, 32, 38]);
    const hole = solidFrame([240, 240, 240]);
    copyBox(missingSurface, hole, { x: 0, y: 0, width: 72, height: 12 });

    expect(classifyStableSurfaceHole({
      frame: missingSurface,
      oldReference: oldFrame,
      targetReference: targetFrame,
      candidatePixelIndexes: candidates,
      maxConnectedBlocks: 5,
    }).exposed).toBe(true);
  });

  it('excludes portrait pixels from Gallery and hole classifiers', () => {
    const { gallery, oldFrame, targetFrame } = references();
    const galleryCandidates = galleryCandidateIndexes({
      galleryReference: gallery,
      oldReference: oldFrame,
      targetReference: targetFrame,
      bounds: FULL_FRAME,
      excludedBounds: [PORTRAIT],
    });
    const stableCandidates = stableSurfaceCandidateIndexes({
      oldReference: oldFrame,
      targetReference: targetFrame,
      bounds: FULL_FRAME,
      excludedBounds: [PORTRAIT],
    });
    const portraitOnlyChange = solidFrame([28, 32, 38]);
    copyBox(portraitOnlyChange, gallery, PORTRAIT);

    expect(classifyGalleryExposure({
      frame: portraitOnlyChange,
      galleryReference: gallery,
      oldReference: oldFrame,
      targetReference: targetFrame,
      candidatePixelIndexes: galleryCandidates,
    }).exposed).toBe(false);
    expect(classifyStableSurfaceHole({
      frame: portraitOnlyChange,
      oldReference: oldFrame,
      targetReference: targetFrame,
      candidatePixelIndexes: stableCandidates,
    }).exposed).toBe(false);
  });
});
