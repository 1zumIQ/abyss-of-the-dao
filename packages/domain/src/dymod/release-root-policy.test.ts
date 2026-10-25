import { describe, expect, it } from 'vitest';

import {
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
