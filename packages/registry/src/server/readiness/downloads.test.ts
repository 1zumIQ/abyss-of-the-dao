import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { MaterializedRegistrySnapshot } from '../materialized/registry-reader';

const dependencies = vi.hoisted(() => ({
  privateFact: vi.fn<(...input: unknown[]) => Promise<unknown>>(),
}));

vi.mock('../private-artifact-fact', async (importOriginal) => ({
  ...await importOriginal<typeof import('../private-artifact-fact')>(),
  readDrizzlePrivateArtifactFact: dependencies.privateFact,
}));

import { probeRepresentativePrivateArtifact } from './downloads';

const packageId = 'dlc:daoyuan.example';
const version = '1.0.0';
const artifact = Object.freeze({
  sha256: 'a'.repeat(64),
  byteLength: 1_024,
  mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
});
const downloadableSnapshot = {
  index: {
    packages: [{
      availability: 'available',
      packageId,
      releases: [{ availability: 'available', version, artifact }],
    }],
  },
} as unknown as MaterializedRegistrySnapshot;
const emptySnapshot = {
  index: { packages: [] },
} as unknown as MaterializedRegistrySnapshot;

const transaction = Object.freeze({ kind: 'transaction' });
const databaseExecute = vi.fn(async () => undefined);
const databaseTransaction = vi.fn(async (
  operation: (value: typeof transaction) => Promise<unknown>,
) => operation(transaction));
const execute = vi.fn(async (
  operation: (database: never) => Promise<unknown>,
) => operation({
  execute: databaseExecute,
  transaction: databaseTransaction,
} as never)) as never;

beforeEach(() => {
  vi.clearAllMocks();
  dependencies.privateFact.mockResolvedValue({
    environment: 'production',
    packageId,
    version,
    artifact,
  });
});

describe('Registry download readiness', () => {
  it('reads the representative Production private fact in one transaction', async () => {
    await expect(probeRepresentativePrivateArtifact(downloadableSnapshot, execute))
      .resolves.toBeUndefined();

    expect(dependencies.privateFact).toHaveBeenCalledExactlyOnceWith(
      transaction,
      { packageId, version, environment: 'production' },
    );
    expect(databaseExecute).not.toHaveBeenCalled();
  });

  it('treats an empty download catalog as healthy after a minimal Neon query', async () => {
    await expect(probeRepresentativePrivateArtifact(emptySnapshot, execute))
      .resolves.toBeUndefined();

    expect(dependencies.privateFact).not.toHaveBeenCalled();
    expect(databaseTransaction).not.toHaveBeenCalled();
    expect(databaseExecute).toHaveBeenCalledOnce();
  });

  it('fails when the representative private artifact does not match the Registry', async () => {
    dependencies.privateFact.mockResolvedValueOnce({
      environment: 'production',
      packageId,
      version,
      artifact: { ...artifact, sha256: 'b'.repeat(64) },
    });

    await expect(probeRepresentativePrivateArtifact(downloadableSnapshot, execute))
      .rejects.toMatchObject({ reason: 'content_mismatch' });
  });
});
