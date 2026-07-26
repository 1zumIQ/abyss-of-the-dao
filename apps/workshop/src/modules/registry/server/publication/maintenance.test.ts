import { generateKeyPairSync } from 'node:crypto';

import {
  cardManifestCodec,
  loadPublishedCardManifest,
} from '@daoyuan/catalog-data/workshop-card-manifests';
import { describe, expect, it, vi } from 'vitest';

import {
  encodeRegistryCanonicalJson,
  registryIndexWireSchemaV1,
  registrySnapshotPublicationSourceCodec,
  verifyRegistryIndexCanonicalBytes,
  type VerifiedRegistryIndex,
} from '@/modules/registry/domain';

import { composeRegistryBootstrapBaseV1 } from './index-composer';
import {
  WORKSHOP_REGISTRY_MAINTENANCE_MAX_INITIAL_DRAINS,
  createRegistryCardManifestSetV2,
  createWorkshopRegistryMaintenanceService,
  type RegistryMaintenanceBaseV1,
  type RegistryMaintenancePreparedRequestV1,
  type WorkshopRegistryMaintenancePublicationPort,
} from './maintenance';
import type { RegistryMetadataQueueDrainResult } from './metadata-queue';
import { createEd25519RegistrySnapshotDescriptorSignerV1 } from './signer';

const IDS = Object.freeze({
  request: '018f2000-0000-7000-8000-000000000001',
  packageRecord: '018f2000-0000-7000-8000-000000000002',
});
const NOW = '2026-07-21T03:04:05.006Z';
const CONTENT_BASE = 'https://workshop-content.example/';

type VerifiedIndex = VerifiedRegistryIndex;

async function currentBase(
  verifiedIndex: VerifiedIndex,
  createdAt = '2026-07-20T03:04:05.006Z',
): Promise<Extract<RegistryMaintenanceBaseV1, { kind: 'current' }>> {
  const keyPair = generateKeyPairSync('ed25519');
  const descriptor = createEd25519RegistrySnapshotDescriptorSignerV1({
    trustDomain: 'preview',
    keyId: 'preview-registry-v1',
    privateKey: keyPair.privateKey,
  }).sign({
    trustDomain: 'preview',
    generation: '1',
    createdAtEpochMilliseconds: Date.parse(createdAt),
    contentBaseUrl: CONTENT_BASE,
    indexIdentity: {
      sha256: verifiedIndex.identity.sha256,
      byteLength: verifiedIndex.identity.byteLength,
    },
  });
  return Object.freeze({
    kind: 'current',
    descriptor: descriptor.descriptor,
    descriptorHash: descriptor.identity.sha256,
    verifiedIndex,
  });
}

function succeeded(
  kind: 'card_manifests_changed' | 'snapshot_renewal' = 'card_manifests_changed',
  recovery: 'committed' | 'recovered' = 'committed',
): RegistryMetadataQueueDrainResult {
  return Object.freeze({
    status: 'succeeded',
    requestId: IDS.request,
    kind,
    generation: '2',
    changed: true,
    recovery,
  });
}

function createPort(input: Readonly<{
  base: RegistryMaintenanceBaseV1;
  drainResults: RegistryMetadataQueueDrainResult[];
  prepared?: RegistryMaintenancePreparedRequestV1;
  events?: string[];
}>): WorkshopRegistryMaintenancePublicationPort & Readonly<{
  prepareMaintenanceRequest: ReturnType<typeof vi.fn>;
  readMaintenanceBase: ReturnType<typeof vi.fn>;
}> {
  const drainResults = [...input.drainResults];
  const events = input.events ?? [];
  const prepareMaintenanceRequest = vi.fn(async ({ sourceEnvelope }) => {
    events.push(`prepare:${registrySnapshotPublicationSourceCodec.decode(sourceEnvelope).data.kind}`);
    return input.prepared ?? Object.freeze({
      requestId: IDS.request,
      kind: registrySnapshotPublicationSourceCodec.decode(sourceEnvelope).data.kind,
      status: 'pending',
    }) as RegistryMaintenancePreparedRequestV1;
  });
  const readMaintenanceBase = vi.fn(async () => {
    events.push('read-base');
    return input.base;
  });
  return {
    drainNextMetadataRequest: async () => {
      events.push('drain');
      return drainResults.shift() ?? Object.freeze({ status: 'empty' });
    },
    readMaintenanceBase,
    prepareMaintenanceRequest,
  };
}

async function packageFixture() {
  const publisherId = `pub_v1_${'a'.repeat(32)}`;
  return {
    packageId: `mod:${publisherId}.maintenance_fixture`,
    type: 'mod',
    availability: 'available',
    publisher: {
      publisherId,
      currentDisplayName: 'Maintenance fixture',
      currentAvatarUrl: null,
    },
    releases: [{
      version: '1.0.0',
      availability: 'available',
      displayName: 'Maintenance fixture',
      summary: 'A Registry maintenance package fixture',
      publishedAt: '2026-07-20T00:00:00.000Z',
      counts: {
        dependencies: 1,
        conflicts: 0,
        worldbookEntries: 1,
        characterEntries: 0,
        regexEntries: 0,
        styles: 0,
        assets: 0,
      },
      dependencies: { 'daoyuan.core': '>=5.1.0 <6.0.0' },
      conflicts: {},
      releaseDocument: {
        pathname: `packages/${IDS.packageRecord}/releases/1.0.0/release-document.json`,
        sha256: 'a'.repeat(64),
        byteLength: 1_024,
        mediaType: 'application/json',
      },
      artifact: {
        pathname: `packages/${IDS.packageRecord}/releases/1.0.0/artifact.dymod`,
        sha256: 'b'.repeat(64),
        byteLength: 2_048,
        mediaType: 'application/vnd.daoyuan.dymod+zip',
      },
    }],
  } as const;
}

describe('Workshop Registry maintenance', () => {
  it('hashes the sorted current CardManifest V2 envelope set deterministically', async () => {
    const [v51, v52] = await Promise.all([
      loadPublishedCardManifest('5.1.0'),
      loadPublishedCardManifest('5.2.0'),
    ]);

    const forward = createRegistryCardManifestSetV2([v51, v52]);
    const reverseEnvelopes = createRegistryCardManifestSetV2([
      cardManifestCodec.encode(v52),
      cardManifestCodec.encode(v51),
    ]);

    expect(reverseEnvelopes.hash).toBe(forward.hash);
    expect(reverseEnvelopes.manifests.map(({ coreVersion }) => coreVersion)).toEqual([
      '5.1.0',
      '5.2.0',
    ]);
  });

  it('bootstraps a CardManifest-only Registry as one durable generation', async () => {
    const v51 = await loadPublishedCardManifest('5.1.0');
    const events: string[] = [];
    const port = createPort({
      base: { kind: 'empty' },
      drainResults: [{ status: 'empty' }, succeeded()],
      events,
    });
    const service = createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v51],
      now: () => NOW,
    });

    await expect(service.runMaintenance()).resolves.toMatchObject({
      action: {
        kind: 'card_manifests_changed',
        requestId: IDS.request,
        generation: '2',
      },
    });
    expect(events).toEqual([
      'drain',
      'read-base',
      'prepare:card_manifests_changed',
      'drain',
    ]);
    expect(port.prepareMaintenanceRequest).toHaveBeenCalledWith(expect.objectContaining({
      expectedHeadDescriptorHash: null,
      sourceChangedAt: '1970-01-01T00:00:00.000Z',
    }));
  });

  it('does nothing when the Git set is current and the descriptor is outside 24 hours', async () => {
    const v51 = await loadPublishedCardManifest('5.1.0');
    const index = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51],
      packages: [],
    });
    const port = createPort({
      base: await currentBase(index.verifiedIndex, NOW),
      drainResults: [{ status: 'empty' }],
    });

    await expect(createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v51],
      now: () => NOW,
    }).runMaintenance()).resolves.toMatchObject({
      action: { kind: 'none', reason: 'descriptor_fresh' },
    });
    expect(port.prepareMaintenanceRequest).not.toHaveBeenCalled();
  });

  it('accepts a canonical historical V1 Index after migration to the current model', async () => {
    const v51 = await loadPublishedCardManifest('5.1.0');
    const historical = encodeRegistryCanonicalJson(registryIndexWireSchemaV1, {
      schemaVersion: 1,
      cardManifests: [v51],
      packages: [],
    });
    const verifiedIndex = await verifyRegistryIndexCanonicalBytes(historical.bytes);
    const port = createPort({
      base: await currentBase(verifiedIndex, NOW),
      drainResults: [{ status: 'empty' }],
    });

    expect(verifiedIndex).toMatchObject({
      sourceSchemaVersion: 1,
      current: { schemaVersion: 3 },
      identity: { canonicalJson: historical.canonicalJson },
    });
    await expect(createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v51],
      now: () => NOW,
    }).runMaintenance()).resolves.toMatchObject({
      action: { kind: 'none', reason: 'descriptor_fresh' },
    });
    expect(port.prepareMaintenanceRequest).not.toHaveBeenCalled();
  });

  it('renews inside 24 hours while binding the exact current Index identity', async () => {
    const v51 = await loadPublishedCardManifest('5.1.0');
    const index = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51],
      packages: [],
    });
    const base = await currentBase(
      index.verifiedIndex,
      '2026-07-14T04:04:05.006Z',
    );
    const port = createPort({
      base,
      drainResults: [{ status: 'empty' }, succeeded('snapshot_renewal')],
    });

    await expect(createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v51],
      now: () => NOW,
    }).runMaintenance()).resolves.toMatchObject({
      action: { kind: 'snapshot_renewal', generation: '2' },
    });
    const preparation = port.prepareMaintenanceRequest.mock.calls[0]![0];
    expect(preparation.expectedHeadDescriptorHash).toBe(base.descriptorHash);
    expect(registrySnapshotPublicationSourceCodec.decode(
      preparation.sourceEnvelope,
    ).data).toEqual({
      kind: 'snapshot_renewal',
      indexIdentity: {
        sha256: index.verifiedIndex.identity.sha256,
        byteLength: index.verifiedIndex.identity.byteLength,
      },
    });
  });

  it('fails closed with resolver-required for drift over a nonempty package directory', async () => {
    const [v51, v52] = await Promise.all([
      loadPublishedCardManifest('5.1.0'),
      loadPublishedCardManifest('5.2.0'),
    ]);
    const index = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51],
      packages: [await packageFixture()],
    });
    const port = createPort({
      base: await currentBase(index.verifiedIndex),
      drainResults: [{ status: 'empty' }],
    });

    await expect(createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v51, v52],
      now: () => NOW,
    }).runMaintenance()).rejects.toMatchObject({
      code: 'REGISTRY_MAINTENANCE_RESOLVER_REQUIRED',
    });
    expect(port.prepareMaintenanceRequest).not.toHaveBeenCalled();
  });

  it('renews the pinned verified Index when manifest drift still requires a solver', async () => {
    const [v51, v52] = await Promise.all([
      loadPublishedCardManifest('5.1.0'),
      loadPublishedCardManifest('5.2.0'),
    ]);
    const index = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51],
      packages: [await packageFixture()],
    });
    const base = await currentBase(
      index.verifiedIndex,
      '2026-07-14T04:04:05.006Z',
    );
    const port = createPort({
      base,
      drainResults: [{ status: 'empty' }, succeeded('snapshot_renewal')],
    });

    await expect(createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v51, v52],
      now: () => NOW,
    }).runMaintenance()).resolves.toMatchObject({
      action: { kind: 'snapshot_renewal', generation: '2' },
    });

    expect(port.prepareMaintenanceRequest).toHaveBeenCalledOnce();
    const preparation = port.prepareMaintenanceRequest.mock.calls[0]![0];
    expect(preparation.expectedHeadDescriptorHash).toBe(base.descriptorHash);
    expect(registrySnapshotPublicationSourceCodec.decode(
      preparation.sourceEnvelope,
    ).data).toEqual({
      kind: 'snapshot_renewal',
      indexIdentity: {
        sha256: index.verifiedIndex.identity.sha256,
        byteLength: index.verifiedIndex.identity.byteLength,
      },
    });
  });

  it('does not renew an expired descriptor', async () => {
    const v51 = await loadPublishedCardManifest('5.1.0');
    const index = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51],
      packages: [await packageFixture()],
    });
    const port = createPort({
      base: await currentBase(
        index.verifiedIndex,
        '2026-07-14T03:04:05.006Z',
      ),
      drainResults: [{ status: 'empty' }],
    });

    await expect(createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v51],
      now: () => NOW,
    }).runMaintenance()).rejects.toMatchObject({
      code: 'REGISTRY_MAINTENANCE_CURRENT_INVALID',
      cause: { code: 'REGISTRY_SNAPSHOT_EXPIRED' },
    });
    expect(port.prepareMaintenanceRequest).not.toHaveBeenCalled();
  });

  it('does not renew a current base whose verified Index bytes are invalid', async () => {
    const v51 = await loadPublishedCardManifest('5.1.0');
    const index = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51],
      packages: [await packageFixture()],
    });
    const base = await currentBase(
      index.verifiedIndex,
      '2026-07-14T04:04:05.006Z',
    );
    const tamperedBytes = Uint8Array.from(base.verifiedIndex.identity.bytes);
    tamperedBytes[tamperedBytes.byteLength - 1] ^= 1;
    const port = createPort({
      base: Object.freeze({
        ...base,
        verifiedIndex: Object.freeze({
          ...base.verifiedIndex,
          identity: Object.freeze({
            ...base.verifiedIndex.identity,
            bytes: tamperedBytes,
          }),
        }),
      }),
      drainResults: [{ status: 'empty' }],
    });

    await expect(createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v51],
      now: () => NOW,
    }).runMaintenance()).rejects.toMatchObject({
      code: 'REGISTRY_MAINTENANCE_CURRENT_INVALID',
    });
    expect(port.prepareMaintenanceRequest).not.toHaveBeenCalled();
  });

  it('does not inspect mutable manifests after the publication port rejects an unverified head', async () => {
    const v51 = await loadPublishedCardManifest('5.1.0');
    const index = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51],
      packages: [],
    });
    const port = createPort({
      base: await currentBase(index.verifiedIndex),
      drainResults: [{ status: 'empty' }],
    });
    const untrusted = Object.assign(new Error('untrusted current pointer'), {
      code: 'REGISTRY_CURRENT_POINTER_UNTRUSTED',
    });
    port.readMaintenanceBase.mockRejectedValueOnce(untrusted);
    const loadCardManifests = vi.fn(async () => [v51]);

    await expect(createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests,
      now: () => NOW,
    }).runMaintenance()).rejects.toBe(untrusted);
    expect(loadCardManifests).not.toHaveBeenCalled();
    expect(port.prepareMaintenanceRequest).not.toHaveBeenCalled();
  });

  it('stops after the bounded drain and never inspects mutable Git state', async () => {
    const v51 = await loadPublishedCardManifest('5.1.0');
    const index = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51],
      packages: [],
    });
    const port = createPort({
      base: await currentBase(index.verifiedIndex),
      drainResults: Array.from(
        { length: WORKSHOP_REGISTRY_MAINTENANCE_MAX_INITIAL_DRAINS },
        () => succeeded(),
      ),
    });

    await expect(createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v51],
    }).runMaintenance()).rejects.toMatchObject({
      code: 'REGISTRY_MAINTENANCE_QUEUE_LIMIT_REACHED',
    });
    expect(port.readMaintenanceBase).not.toHaveBeenCalled();
  });

  it('treats response-loss recovery as a completed drain before checking drift', async () => {
    const v51 = await loadPublishedCardManifest('5.1.0');
    const index = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51],
      packages: [],
    });
    const port = createPort({
      base: await currentBase(index.verifiedIndex, NOW),
      drainResults: [succeeded('card_manifests_changed', 'recovered'), { status: 'empty' }],
    });

    await expect(createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v51],
      now: () => NOW,
    }).runMaintenance()).resolves.toMatchObject({
      initialDrain: { succeededCount: 1, recoveredCount: 1 },
      action: { kind: 'none' },
    });
  });

  it('converges by desired set across an A to B to A history', async () => {
    const [v51, v52] = await Promise.all([
      loadPublishedCardManifest('5.1.0'),
      loadPublishedCardManifest('5.2.0'),
    ]);
    const setA = createRegistryCardManifestSetV2([v51]);
    const setB = createRegistryCardManifestSetV2([v51, v52]);
    const indexA = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51],
      packages: [],
    });
    const indexB = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51, v52],
      packages: [],
    });
    const baseA = await currentBase(indexA.verifiedIndex);
    const baseB = await currentBase(indexB.verifiedIndex);
    const toB = createPort({
      base: baseA,
      drainResults: [{ status: 'empty' }, succeeded()],
    });
    const backToA = createPort({
      base: baseB,
      drainResults: [{ status: 'empty' }, succeeded()],
    });

    await expect(createWorkshopRegistryMaintenanceService({
      publication: toB,
      loadCardManifests: async () => [v51, v52],
      now: () => NOW,
    }).runMaintenance()).resolves.toMatchObject({
      action: { kind: 'card_manifests_changed' },
    });
    await expect(createWorkshopRegistryMaintenanceService({
      publication: backToA,
      loadCardManifests: async () => [v51],
      now: () => NOW,
    }).runMaintenance()).resolves.toMatchObject({
      action: { kind: 'card_manifests_changed' },
    });

    const toBPreparation = toB.prepareMaintenanceRequest.mock.calls[0]![0];
    const backToAPreparation = backToA.prepareMaintenanceRequest.mock.calls[0]![0];
    expect(toBPreparation.idempotencyPrefix).toBe(
      `maintenance:v2:card-manifests:base:${baseA.descriptorHash}:target:${setB.hash}`,
    );
    expect(backToAPreparation.idempotencyPrefix).toBe(
      `maintenance:v2:card-manifests:base:${baseB.descriptorHash}:target:${setA.hash}`,
    );
    expect(registrySnapshotPublicationSourceCodec.decode(
      backToAPreparation.sourceEnvelope,
    ).data).toMatchObject({
      kind: 'card_manifests_changed',
      cardManifests: [{ coreVersion: '5.1.0' }],
    });
  });
});
