import { describe, expect, it, vi } from 'vitest';

import { createImageAssetManifest, type ImageAssetManifest } from '@daoyuan/data/image-manifest';
import { catalogImages, diffImageAssetManifestEntries, selectImageSyncVersions } from './catalog-images';

vi.mock('@daoyuan/data/image-cleanup', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/data/image-cleanup')>(),
  createImageCleanupR2Client: vi.fn(async () => {
    throw new Error('wrangler printed {"token":"secret-token-value"}');
  }),
}));

function manifestWith(entries: Record<string, unknown>): ImageAssetManifest {
  return { ...createImageAssetManifest(), entries } as unknown as ImageAssetManifest;
}

const context = { workspaceRoot: '/nonexistent', repositoryRoot: '/nonexistent', environment: {}, log: () => undefined, signal: new AbortController().signal };

describe('diffImageAssetManifestEntries', () => {
  it('reports added, removed and rewritten source entries', () => {
    const current = manifestWith({ a: { v: 1 }, b: { v: 1 }, c: { v: 1 } });
    const next = manifestWith({ a: { v: 1 }, b: { v: 2 }, d: { v: 1 } });
    expect(diffImageAssetManifestEntries(current, next)).toEqual({ added: ['d'], removed: ['c'], changed: ['b'] });
    expect(diffImageAssetManifestEntries(current, current)).toEqual({ added: [], removed: [], changed: [] });
  });
});

describe('catalogImages', () => {
  it('rejects unregistered versions as a failed outcome', () => {
    expect(() => selectImageSyncVersions({ versions: ['v0'], all: false })).toThrow(
      expect.objectContaining({ status: 'failed', message: expect.stringContaining('Invalid version: v0') }),
    );
  });

  it('blocks cleanup without Cloudflare credentials and drops the Wrangler output', async () => {
    const failure = await catalogImages.cleanupClient(context).catch((error: unknown) => error);
    expect(failure).toMatchObject({ status: 'blocked', missing: ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'] });
    expect(JSON.stringify(failure)).not.toContain('secret-token-value');
    expect((failure as Error).message).not.toContain('secret-token-value');
  });

  it('rejects a cleanup directory outside the image root', () => {
    expect(() => catalogImages.cleanupDirectory('scripts')).toThrow();
  });
});
