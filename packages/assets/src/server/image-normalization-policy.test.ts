import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WORKSHOP_SOURCE_IMAGE_MAX_EDGE,
  WORKSHOP_SOURCE_IMAGE_MAX_PIXELS,
} from '@daoyuan/domain/assets';
import {
  requireWorkshopImageDimensions,
  requireWorkshopImageInput,
} from './image-normalization-policy';

const png = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);

describe('image normalization admission', () => {
  it('admits the exact byte limit and rejects oversize input before decoding', () => {
    const bytes = new Uint8Array(WORKSHOP_RAW_IMAGE_MAX_BYTES + 1);
    bytes.set(png);
    expect(requireWorkshopImageInput({
      bytes: bytes.subarray(0, WORKSHOP_RAW_IMAGE_MAX_BYTES),
      declaredMediaType: 'image/png',
    })).toBe('image/png');
    expect(() => requireWorkshopImageInput({ bytes, declaredMediaType: 'image/jpeg' }))
      .toThrow(expect.objectContaining({ code: 'SOURCE_SIZE_EXCEEDED' }));
  });

  it.each([
    [undefined, 1],
    [1, 0],
    [1.5, 1],
  ])('rejects invalid decoded dimensions %s × %s', (width, height) => {
    expect(() => requireWorkshopImageDimensions(width, height))
      .toThrow(expect.objectContaining({ code: 'SOURCE_DIMENSIONS_INVALID' }));
  });

  it('bounds source dimensions by both edges and total pixels', () => {
    expect(() => requireWorkshopImageDimensions(WORKSHOP_SOURCE_IMAGE_MAX_EDGE, 1)).not.toThrow();
    expect(() => requireWorkshopImageDimensions(WORKSHOP_SOURCE_IMAGE_MAX_EDGE + 1, 1))
      .toThrow(expect.objectContaining({ code: 'SOURCE_EDGE_LIMIT_EXCEEDED' }));
    const edge = Math.ceil(Math.sqrt(WORKSHOP_SOURCE_IMAGE_MAX_PIXELS));
    expect(() => requireWorkshopImageDimensions(edge, edge))
      .toThrow(expect.objectContaining({ code: 'SOURCE_PIXEL_LIMIT_EXCEEDED' }));
  });
});
