import { generateKeyPairSync } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runPromise } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import { WorkshopRegistryError } from '@daoyuan/registry/domain/errors';

const mocks = vi.hoisted(() => ({
  loadSnapshot: vi.fn(),
  fetchReleaseDocumentBytes: vi.fn(),
  loadVerified: vi.fn(),
  assertFresh: vi.fn(),
}));

vi.mock('@daoyuan/registry/server/materialized/read-runtime', () => ({
  createWorkshopMaterializedRegistryRuntime: () => ({
    loadSnapshot: mocks.loadSnapshot,
    fetchReleaseDocumentBytes: mocks.fetchReleaseDocumentBytes,
  }),
}));
vi.mock('@daoyuan/registry/server/materialized/release-document', () => ({
  readVerifiedMaterializedReleaseDocument: mocks.loadVerified,
}));
vi.mock('@daoyuan/domain/registry/snapshot', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/domain/registry/snapshot')>(),
  assertRegistrySnapshotDescriptorFreshAtV1: mocks.assertFresh,
}));

const { readWorkshopReleaseDocument } = await import('./materialized-runtime');

const identity = { packageId: 'dlc:daoyuan.winter', version: '1.0.0' } as const;
const snapshot = { descriptor: { contentBaseUrl: 'https://workshop-content.example/' } };
const document = { entries: {} };

beforeEach(() => {
  vi.stubEnv('DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN', 'https://workshop-content.example');
  vi.stubEnv('DAOYUAN_ENVIRONMENT', 'development');
  vi.stubEnv('DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY', JSON.stringify({
    schemaVersion: 1,
    data: {
      trustDomain: 'preview',
      keys: {
        'preview-registry-v1': {
          algorithm: 'Ed25519',
          format: 'raw',
          encoding: 'base64url',
          value: generateKeyPairSync('ed25519').publicKey.export({ format: 'jwk' }).x!,
        },
      },
    },
  }));
  mocks.loadSnapshot.mockReset().mockResolvedValue(snapshot);
  mocks.loadVerified.mockReset();
  mocks.assertFresh.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('listed ReleaseDocument of the current Registry', () => {
  it.each(['available', 'yanked'] as const)('reads a verified %s release for frozen review', async (availability) => {
    mocks.loadVerified.mockReturnValueOnce(Effect.succeed({ release: { availability }, document }));

    await expect(runPromise(readWorkshopReleaseDocument(identity, 'listed'))).resolves.toEqual({ contentBaseUrl: snapshot.descriptor.contentBaseUrl, document });
    expect(mocks.assertFresh).toHaveBeenCalledWith(snapshot.descriptor, expect.any(Number));
    expect(mocks.loadVerified).toHaveBeenCalledWith(
      snapshot,
      identity.packageId,
      identity.version,
      mocks.fetchReleaseDocumentBytes,
      'listed',
    );
  });

  it.each(['PACKAGE_NOT_FOUND', 'RELEASE_NOT_FOUND'] as const)('answers %s as no release', async (code) => {
    mocks.loadVerified.mockReturnValueOnce(Effect.fail(new WorkshopRegistryError(code, 'missing')));

    await expect(runPromise(readWorkshopReleaseDocument(identity, 'listed'))).resolves.toBeNull();
  });

  it('rejects a stale Registry or a failed document read', async () => {
    mocks.assertFresh.mockImplementationOnce(() => { throw new Error('stale descriptor'); });
    await expect(runPromise(readWorkshopReleaseDocument(identity, 'listed'))).rejects.toThrow('stale descriptor');

    mocks.loadVerified.mockReturnValueOnce(Effect.fail(new Error('fetch failed')));
    await expect(runPromise(readWorkshopReleaseDocument(identity, 'listed'))).rejects.toThrow('fetch failed');
  });
});
