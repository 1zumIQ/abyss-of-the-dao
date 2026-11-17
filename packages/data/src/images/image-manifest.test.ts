import { describe, expect, it } from 'vitest';

import { managedImageOgSize } from '@daoyuan/content/images';

import { createImageProfileFingerprint, readImageAssetManifest } from './image-manifest';

describe('the committed image manifest', () => {
  const manifest = readImageAssetManifest();

  it('was produced by the current image profile', () => {
    // Moving the OG profile into the shared contract must not ask for a re-sync.
    expect(manifest.profileFingerprint).toBe(createImageProfileFingerprint());
  });

  it('holds the OG size the shared profile computes for every image', () => {
    const assets = Object.values(manifest.entries);
    expect(assets.length).toBeGreaterThan(1_000);
    for (const { variants } of assets) {
      expect({ width: variants.og.width, height: variants.og.height })
        .toEqual(managedImageOgSize(variants.image));
    }
  });
});
