import { describe, expect, it, vi } from 'vitest';

import {
  cleanUnusedImageAssets,
  createImageCleanupPlan,
  normalizeImageCleanupDirectory,
  parseImageCleanupArgs,
} from './clean-r2-images';
import {
  buildImageAssetKey,
  createImageAssetManifest,
  createImageProfileFingerprint,
  type ImageAssetManifest,
} from './sync-r2-images';

const referencedKey = buildImageAssetKey({
  name: '林若悠',
  variant: 'image',
  outputHash: 'a'.repeat(64),
});
const referencedOgKey = buildImageAssetKey({
  name: '林若悠',
  variant: 'og',
  outputHash: 'b'.repeat(64),
});

function manifest(): ImageAssetManifest {
  const profileFingerprint = createImageProfileFingerprint();
  return {
    ...createImageAssetManifest(),
    profileFingerprint,
    entries: {
      'https://example.com/lin.png': {
        sourceUrl: 'https://example.com/lin.png',
        sourceHash: 'c'.repeat(64),
        profileFingerprint,
        usages: [{
          version: 'v53',
          name: '林若悠',
          portraitType: 'default',
          index: 0,
        }],
        variants: {
          image: {
            key: referencedKey,
            url: `https://cdn.example.com/${referencedKey}`,
            outputHash: 'a'.repeat(64),
            width: 24,
            height: 36,
            bytes: 100,
            blurDataURL: 'data:image/webp;base64,UklGRg==',
          },
          og: {
            key: referencedOgKey,
            url: `https://cdn.example.com/${referencedOgKey}`,
            outputHash: 'b'.repeat(64),
            width: 512,
            height: 768,
            bytes: 50,
          },
        },
      },
    },
  };
}

describe('R2 image cleanup planning', () => {
  it('cleans only direct children of the default v1 directory', () => {
    const unusedKey = 'characters/images/v1/orphan.image.0123456789.webp';
    const plan = createImageCleanupPlan({
      manifest: manifest(),
      objectKeys: [
        referencedKey,
        unusedKey,
        'characters/images/v1/nested/orphan.webp',
        'characters/images/legacy.webp',
      ],
    });

    expect(plan).toEqual({
      directory: 'characters/images/v1',
      referencedKeys: [referencedKey],
      unusedKeys: [unusedKey],
    });
  });

  it('does not enter v1 when the configured directory is its parent', () => {
    const directUnusedKey = 'characters/images/legacy.webp';
    const plan = createImageCleanupPlan({
      manifest: manifest(),
      directory: 'characters/images',
      objectKeys: [
        directUnusedKey,
        referencedKey,
        'characters/images/v1/orphan.webp',
      ],
    });

    expect(plan.referencedKeys).toEqual([]);
    expect(plan.unusedKeys).toEqual([directUnusedKey]);
  });

  it('restricts cleanup to the character image namespace', () => {
    expect(normalizeImageCleanupDirectory('characters/images/v1/'))
      .toBe('characters/images/v1');
    expect(() => normalizeImageCleanupDirectory('scripts/prod'))
      .toThrow('must be characters/images or one of its descendants');
    expect(() => normalizeImageCleanupDirectory('characters/images/../scripts'))
      .toThrow('Invalid image cleanup directory');
  });
});

describe('R2 image cleanup execution', () => {
  it('is a dry run unless apply is explicit', async () => {
    const unusedKey = 'characters/images/v1/orphan.webp';
    const deleteObject = vi.fn(async () => undefined);
    const result = await cleanUnusedImageAssets({
      manifest: manifest(),
      listObjects: async () => [referencedKey, unusedKey],
      deleteObject,
    });

    expect(result.unusedKeys).toEqual([unusedKey]);
    expect(result.deletedKeys).toEqual([]);
    expect(deleteObject).not.toHaveBeenCalled();
  });

  it('deletes planned keys and verifies they no longer exist', async () => {
    const unusedKey = 'characters/images/v1/orphan.webp';
    const objects = new Set([referencedKey, unusedKey]);
    const result = await cleanUnusedImageAssets({
      manifest: manifest(),
      apply: true,
      listObjects: async () => [...objects],
      deleteObject: async (key) => {
        objects.delete(key);
      },
    });

    expect(result.deletedKeys).toEqual([unusedKey]);
    expect(objects).toEqual(new Set([referencedKey]));
  });
});

describe('R2 image cleanup CLI', () => {
  it('uses safe defaults and accepts an explicit non-recursive directory', () => {
    expect(parseImageCleanupArgs([])).toMatchObject({
      apply: false,
      bucket: 'daoyuan',
      directory: 'characters/images/v1',
    });
    expect(parseImageCleanupArgs([
      '--apply',
      '--directory',
      'characters/images',
      '--bucket=assets',
    ])).toMatchObject({
      apply: true,
      bucket: 'assets',
      directory: 'characters/images',
    });
  });
});
