// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';

import type { ImageIndexV2 } from '@daoyuan/catalog/images';
import type { WorkshopEntryIndexEnvelopeV1 } from '@daoyuan/catalog/embed/protocol/workshop-entry-index';

import {
  DAOYUAN_WORKSHOP_API_ERROR_CODES,
  DaoyuanWorkshopApiError,
  createDaoyuanWorkshopPublicApi,
} from './public-api';

describe('Daoyuan Workshop public API', () => {
  it('exposes only the frozen open and asynchronous content capabilities', async () => {
    const imageIndex = Object.freeze({}) as ImageIndexV2;
    const entryIndex = Object.freeze({}) as WorkshopEntryIndexEnvelopeV1;
    const open = vi.fn();
    const getEntry = vi.fn().mockResolvedValue(entryIndex);
    const getImages = vi.fn().mockResolvedValue(imageIndex);

    const api = createDaoyuanWorkshopPublicApi({ open, getEntry, getImages });

    expect(Object.isFrozen(api)).toBe(true);
    expect(Object.keys(api).sort()).toEqual(['getEntry', 'getImages', 'open']);
    expect(api.open).toBe(open);
    expect(api.getEntry).toBe(getEntry);
    expect(api.getImages).toBe(getImages);
    expect(Object.getOwnPropertyDescriptor(api, 'images')).toBeUndefined();
    await expect(api.getEntry()).resolves.toBe(entryIndex);
    await expect(api.getImages()).resolves.toBe(imageIndex);
  });

  it('exposes six actionable codes without internal diagnostics', () => {
    expect(DAOYUAN_WORKSHOP_API_ERROR_CODES).toEqual([
      'WORKSHOP_ENTRIES_INVALID',
      'WORKSHOP_ENTRIES_READ_FAILED',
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
