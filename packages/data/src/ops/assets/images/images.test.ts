import { createTestOperationContext } from '@daoyuan/cli/operation-testing';
import { imagesSyncContract, imagesVerifyContract } from '@daoyuan/ops-cli/contracts/assets';
import { describe, expect, it, vi } from 'vitest';

import { createImageAssetManifest, type ImageAssetManifest } from '../../../images/image-manifest';
import clean from './clean';
import { diffImageAssetManifestEntries, selectImageSyncVersions } from './shared';
import sync from './sync';

vi.mock('../../../images/clean-r2-images', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../images/clean-r2-images')>(),
  createImageCleanupR2Client: vi.fn(async () => {
    throw new Error('wrangler printed {"token":"secret-token-value"}');
  }),
}));

function manifestWith(entries: Record<string, unknown>): ImageAssetManifest {
  return { ...createImageAssetManifest(), entries } as unknown as ImageAssetManifest;
}

describe('diffImageAssetManifestEntries', () => {
  it('reports added, removed and rewritten source entries', () => {
    const current = manifestWith({ a: { v: 1 }, b: { v: 1 }, c: { v: 1 } });
    const next = manifestWith({ a: { v: 1 }, b: { v: 2 }, d: { v: 1 } });
    expect(diffImageAssetManifestEntries(current, next)).toEqual({ added: ['d'], removed: ['c'], changed: ['b'] });
    expect(diffImageAssetManifestEntries(current, current)).toEqual({ added: [], removed: [], changed: [] });
  });
});

describe('image version selection', () => {
  it('requires exactly one of --versions and --all', () => {
    expect(imagesVerifyContract.input.safeParse({}).success).toBe(false);
    expect(imagesVerifyContract.input.safeParse({ versions: ['v53'], all: true }).success).toBe(false);
    expect(imagesVerifyContract.input.safeParse({ all: true }).success).toBe(true);
    expect(imagesSyncContract.input.safeParse({ versions: ['v53'] }).data).toMatchObject({ apply: false, force: false });
  });

  it('rejects unregistered versions as a failed outcome', () => {
    expect(() => selectImageSyncVersions({ versions: ['v0'], all: false })).toThrow(
      expect.objectContaining({ status: 'failed', message: expect.stringContaining('Invalid version: v0') }),
    );
  });
});

describe('data.assets.images operations', () => {
  it('blocks sync without an asset origin before reading the catalog', async () => {
    const { context, steps } = await createTestOperationContext();
    await expect(sync.run({ versions: ['v53'], all: false, force: false, apply: false }, context)).rejects.toMatchObject({
      status: 'blocked',
      missing: ['DAOYUAN_ASSET_ORIGIN'],
    });
    expect(steps).toEqual([]);
  });

  it('blocks clean without Cloudflare credentials and drops the Wrangler output', async () => {
    const { context, steps } = await createTestOperationContext();
    await expect(clean.run({ apply: false }, context)).rejects.toMatchObject({ status: 'blocked' });
    expect(steps.map((step) => [step.name, step.status])).toEqual([['read-manifest', 'passed'], ['resolve-credentials', 'blocked']]);
    expect(JSON.stringify(steps)).not.toContain('secret-token-value');
  });

  it('fails clean for a directory outside the image root', async () => {
    const { context } = await createTestOperationContext();
    await expect(clean.run({ directory: 'scripts', apply: false }, context)).resolves.toMatchObject({ status: 'failed' });
  });
});
