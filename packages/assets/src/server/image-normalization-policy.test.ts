import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_SOURCE_IMAGE_MAX_EDGE,
  WORKSHOP_SOURCE_IMAGE_MAX_PIXELS,
} from '@daoyuan/domain/assets';
import {
  requireWorkshopImageDimensions,
} from './image-normalization-policy';

describe('image normalization admission', () => {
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
