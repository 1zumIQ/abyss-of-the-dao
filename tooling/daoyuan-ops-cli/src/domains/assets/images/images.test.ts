import { describe, expect, it, vi } from 'vitest';

import type { ImagesProvision } from '@daoyuan/app-manifest/provisions';
import { createTestCapabilityContext } from '../../../kernel/testing/capability-context';
import { imagesSyncContract, imagesVerifyContract } from '../contract';
import clean from './clean';
import sync from './sync';
import { runPromise } from '@daoyuan/effect-kit/run';

function images(overrides: Partial<ImagesProvision> = {}): ImagesProvision {
  return {
    manifestPath: '/repository/packages/data/data/catalog/image-assets.json',
    selectVersions: ({ versions }) => versions ?? [],
    readCatalog: vi.fn(() => ({ entries: [], current: {} })),
    sync: async () => ({ manifest: null, summary: { sourceCount: 0, skippedCount: 0, uploadedKeys: [], plannedUploadKeys: [], failures: [] } }),
    diff: () => ({ added: [], removed: [], changed: [] }),
    writeManifest: () => undefined,
    cleanupDirectory: (directory) => directory ?? 'characters/images/v1',
    readCleanupManifest: () => ({}),
    cleanupClient: async () => ({}),
    clean: async ({ directory }) => ({ directory, referencedKeys: [], unusedKeys: [], deletedKeys: [] }),
    ...overrides,
  };
}

describe('image version selection', () => {
  it('requires exactly one of --versions and --all', () => {
    expect(imagesVerifyContract.input.safeParse({}).success).toBe(false);
    expect(imagesVerifyContract.input.safeParse({ versions: ['v53'], all: true }).success).toBe(false);
    expect(imagesVerifyContract.input.safeParse({ all: true }).success).toBe(true);
    expect(imagesSyncContract.input.safeParse({ versions: ['v53'] }).data).toMatchObject({ apply: false, force: false });
  });
});

describe('assets.images operations', () => {
  it('blocks sync without an asset origin before reading the catalog', async () => {
    const provision = images();
    const { context, steps } = await createTestCapabilityContext({ provision });
    await expect(runPromise(sync.run({ versions: ['v53'], all: false, force: false, apply: false }, context))).rejects.toMatchObject({
      status: 'blocked',
      missing: ['DAOYUAN_ASSET_ORIGIN'],
    });
    expect(steps).toEqual([]);
    expect(provision.readCatalog).not.toHaveBeenCalled();
  });

  it('writes only a complete sync result and reports partial uploads without replacing the last manifest', async () => {
    const manifest = { entries: { portrait: 'uploaded' } };
    const summary = { sourceCount: 2, skippedCount: 0, uploadedKeys: ['a'], plannedUploadKeys: [] };
    const diff = vi.fn(() => ({ added: ['portrait'], removed: [], changed: [] }));
    const writeManifest = vi.fn();
    const provision = images({
      sync: vi.fn()
        .mockResolvedValueOnce({ manifest: null, summary: { ...summary, failures: ['b'] } })
        .mockResolvedValueOnce({ manifest, summary: { ...summary, failures: [] } }),
      diff,
      writeManifest,
    });
    const run = async () => {
      const { context } = await createTestCapabilityContext({ provision }, {
        environment: { DAOYUAN_ASSET_ORIGIN: 'https://assets.example.com' },
      });
      return runPromise(sync.run({ all: true, force: false, apply: true }, context));
    };
    await expect(run()).resolves.toMatchObject({
      status: 'failed', data: { uploaded: 1, failures: 1, applied: true, manifestWritten: false },
    });
    expect(diff).not.toHaveBeenCalled();
    expect(writeManifest).not.toHaveBeenCalled();
    await expect(run()).resolves.toMatchObject({
      status: 'passed', data: { manifestEntries: { added: 1 }, manifestWritten: true },
    });
    expect(writeManifest).toHaveBeenCalledWith(manifest);
  });

  it('stops clean at the credential step when the provision blocks', async () => {
    const provision = images({
      cleanupClient: async () => {
        throw Object.assign(new Error('Cloudflare R2 credentials are unavailable'), { name: 'OperationOutcomeError', status: 'blocked' });
      },
    });
    const { context, steps } = await createTestCapabilityContext({ provision });
    await expect(runPromise(clean.run({ apply: false }, context))).rejects.toMatchObject({ status: 'blocked' });
    expect(steps.map((step) => [step.name, step.status])).toEqual([['read-manifest', 'passed'], ['resolve-credentials', 'blocked']]);
  });

  it('fails clean for a directory the provision rejects', async () => {
    const provision = images({
      cleanupDirectory: () => {
        throw new Error('Image cleanup directory must stay below characters/images');
      },
    });
    const { context } = await createTestCapabilityContext({ provision });
    await expect(runPromise(clean.run({ directory: 'scripts', apply: false }, context))).resolves.toMatchObject({ status: 'failed' });
  });
});
