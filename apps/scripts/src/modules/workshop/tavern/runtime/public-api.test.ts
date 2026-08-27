import { describe, expect, it, vi } from 'vitest';

import type { ImageIndexV2 } from '@daoyuan/catalog/images';

import {
  DAOYUAN_WORKSHOP_API_ERROR_CODES,
  DaoyuanWorkshopApiError,
  createDaoyuanWorkshopPublicApi,
} from './public-api';

describe('Daoyuan Workshop public API', () => {
  it('exposes only the frozen open and asynchronous image capabilities', async () => {
    const imageIndex = Object.freeze({}) as ImageIndexV2;
    const open = vi.fn();
    const getImages = vi.fn().mockResolvedValue(imageIndex);

    const api = createDaoyuanWorkshopPublicApi({ open, getImages });

    expect(Object.isFrozen(api)).toBe(true);
    expect(Object.keys(api).sort()).toEqual(['getImages', 'open']);
    expect(api.open).toBe(open);
    expect(api.getImages).toBe(getImages);
    expect(Object.getOwnPropertyDescriptor(api, 'images')).toBeUndefined();
    await expect(api.getImages()).resolves.toBe(imageIndex);
  });

  it('exposes four actionable codes without internal diagnostics', () => {
    expect(DAOYUAN_WORKSHOP_API_ERROR_CODES).toEqual([
      'WORKSHOP_IMAGES_EMPTY',
      'WORKSHOP_IMAGES_INVALID',
      'WORKSHOP_IMAGES_READ_FAILED',
      'WORKSHOP_API_STALE',
    ]);

    for (const code of DAOYUAN_WORKSHOP_API_ERROR_CODES) {
      const error = new DaoyuanWorkshopApiError(code);

      expect(error).toBeInstanceOf(Error);
      expect(error.code).toBe(code);
      expect(error).not.toHaveProperty('cause');
      expect(error).not.toHaveProperty('diagnostic');
      expect(error).not.toHaveProperty('reason');
    }
  });
});
