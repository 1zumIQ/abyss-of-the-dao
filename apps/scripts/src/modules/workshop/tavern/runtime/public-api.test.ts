import { describe, expect, it, vi } from 'vitest';

import type { ImageIndexV2 } from '@daoyuan/catalog/images';

import { createDaoyuanWorkshopPublicApi } from './public-api';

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
});
