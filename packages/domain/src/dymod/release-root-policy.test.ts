import { describe, expect, it } from 'vitest';

import {
  releaseThumbnailAsset,
  WORKSHOP_DYMOD_COVER_ASSET_PATH,
  workshopDymodPackageReleaseRootAssetIds,
} from './release-root-policy';

describe('Workshop Dymod package release roots', () => {
  it('includes the explicit cover without treating ordinary assets as roots', () => {
    expect(workshopDymodPackageReleaseRootAssetIds({
      cover: { path: WORKSHOP_DYMOD_COVER_ASSET_PATH },
      unused: { path: 'assets/unused.webp' },
    })).toEqual(['cover']);
  });
});

describe('release thumbnail', () => {
  const first = { path: 'assets/z.webp' };
  const second = { path: 'assets/a.webp' };

  it('is the cover, else the asset with the lowest ID, else none', () => {
    const cover = { path: WORKSHOP_DYMOD_COVER_ASSET_PATH };
    expect(releaseThumbnailAsset({ asset_1: first, asset_9: cover })).toEqual(['asset_9', cover]);
    expect(releaseThumbnailAsset({ asset_2: second, asset_1: first })).toEqual(['asset_1', first]);
    expect(releaseThumbnailAsset({})).toBeUndefined();
  });
});
