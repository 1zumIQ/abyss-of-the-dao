import type {
  WorkshopTavernApplyPlanV1,
  WorkshopTavernRegistrySnapshotTransferV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import type {
  WorkshopDymodVerifiedTransport,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/transport-verifier';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const verifyCatalogTransport = vi.hoisted(() => vi.fn());

vi.mock(
  '@daoyuan/catalog/embed/protocol/workshop-dymod/transport-verifier',
  () => ({
    createWorkshopDymodTransportVerifier: () => ({
      verify: verifyCatalogTransport,
    }),
  }),
);

import { createWorkshopTransportArtifactVerifier } from './artifact-verifier';

const plan: WorkshopTavernApplyPlanV1 = {
  kind: 'source-target',
  snapshotId: 'snapshot_0123456789',
  registry: {
    trustDomain: 'preview',
    generation: '1',
    indexSha256: 'a'.repeat(64),
  },
  evidence: [],
  source: {
    componentSelection: null,
    packages: [],
    cardRegexes: [],
    primaryWorldbooks: [],
  },
  target: {
    componentSelection: {
      coreVersion: '5.3.0',
      cardManifestHash: `sha256:${'b'.repeat(64)}`,
      selectedComponentIds: [],
    },
    packages: [],
    cardRegexes: [],
    primaryWorldbooks: [],
  },
};

const registrySnapshot: WorkshopTavernRegistrySnapshotTransferV1 = {
  descriptorBytes: new Uint8Array([1, 2, 3]),
  indexBytes: new Uint8Array([4, 5, 6]),
};

describe('Workshop Tavern artifact verifier', () => {
  beforeEach(() => {
    verifyCatalogTransport.mockReset();
  });

  it('forwards Registry authority bytes to the shared Catalog verifier', async () => {
    const verification: WorkshopDymodVerifiedTransport = {
      registry: {
        identity: { ...plan.registry },
        validFromEpochMilliseconds: 1_700_000_000_000,
        expiresAtEpochMilliseconds: 4_102_444_800_000,
        releases: [],
      },
      materials: [],
    };
    verifyCatalogTransport.mockResolvedValueOnce(verification);
    const verifier = createWorkshopTransportArtifactVerifier({
      schemaVersion: 1,
      keys: [],
    });

    await expect(verifier.verify({
      plan,
      registrySnapshot,
      artifacts: [],
    })).resolves.toBe(verification);
    expect(verifyCatalogTransport).toHaveBeenCalledWith({
      plan,
      registrySnapshot,
      artifacts: [],
    });
  });
});
