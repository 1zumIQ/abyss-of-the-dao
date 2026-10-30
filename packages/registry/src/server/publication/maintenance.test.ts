import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import { generateKeyPairSync } from 'node:crypto';

import {
  cardManifestCodec,
} from '@daoyuan/domain/card-manifest';
import {
  loadPublishedCardManifest,
} from '@daoyuan/card-data/manifests';
import { describe, expect, it, vi } from 'vitest';

import {
  encodeRegistryCanonicalJson,
  registryIndexWireSchemaV1,
  verifyRegistryIndexCanonicalBytes,
  type VerifiedRegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import {
  registrySnapshotPublicationSourceCodec,
} from '@daoyuan/registry/domain';
import {
  REGISTRY_CONSUMER_CACHE_REFRESH_MAX_REQUESTS,
} from '@daoyuan/registry/domain/consumer-cache-invalidation';

import { composeRegistryBootstrapBaseV1 } from './index-composer';
import {
  WORKSHOP_REGISTRY_MAINTENANCE_MAX_INITIAL_DRAINS,
  createRegistryCardManifestSetV1,
  createWorkshopRegistryMaintenanceService,
  type RegistryMaintenanceBaseV1,
  type RegistryMaintenancePreparedRequestV1,
  type WorkshopRegistryMaintenancePublicationPort,
} from './maintenance';
import {
  RegistryMetadataQueueBlockedError,
  type RegistryMetadataQueueDrainResult,
} from './metadata-queue';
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
  hasMore = false,
): Extract<RegistryMetadataQueueDrainResult, { status: 'succeeded' }> {
  return Object.freeze({
    status: 'succeeded',
    requestId: IDS.request,
    kind,
    generation: '2',
    changed: true,
    recovery,
    hasMore,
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
    publishPreparedSnapshotRenewal: async () => {
      events.push('renew');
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
      tags: ['story'],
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
        sha256: 'b'.repeat(64),
        byteLength: 2_048,
        mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
      },
      thumbnail: null,
    }],
  } as const;
}

async function manifestSensitivePackageFixtures() {
  const dependency = await packageFixture();
  const dependentRecordId = '018f2000-0000-7000-8000-000000000003';
  const dependentRelease = dependency.releases[0];
  const dependent = {
    ...dependency,
    packageId: `mod:${dependency.publisher.publisherId}.drift_conflict_fixture`,
    releases: [{
      ...dependentRelease,
      displayName: 'Drift conflict fixture',
      counts: {
        ...dependentRelease.counts,
        conflicts: 1,
      },
      dependencies: {
        [dependency.packageId]: '>=1.0.0 <2.0.0',
      },
      conflicts: {
        'daoyuan.core': '>=5.2.0 <6.0.0',
      },
      releaseDocument: {
        ...dependentRelease.releaseDocument,
        pathname: (
          `packages/${dependentRecordId}/releases/1.0.0/release-document.json`
        ),
      },
      artifact: dependentRelease.artifact,
    }],
  } as const;
  return [dependency, dependent] as const;
}

describe('Workshop Registry maintenance', () => {
  it('hashes the sorted current CardManifest v1 envelope set deterministically', async () => {
    const [v51, v52] = await Promise.all([
      loadPublishedCardManifest('5.1.0'),
      loadPublishedCardManifest('5.2.0'),
    ]);

    const forward = createRegistryCardManifestSetV1([v51, v52]);
    const reverseEnvelopes = createRegistryCardManifestSetV1([
      cardManifestCodec.encode(v52),
      cardManifestCodec.encode(v51),
    ]);

    expect(reverseEnvelopes.hash).toBe(forward.hash);
    expect(reverseEnvelopes.manifests.map(({ coreVersion }) => coreVersion)).toEqual([
      '5.1.0',
      '5.2.0',
    ]);
  });

  it.each(['failed', 'reconciliation_required'] as const)('preserves the %s drain cause during maintenance', async (status) => {
    const cause = new Error('Metadata provider unavailable');
    const port = createPort({ base: { kind: 'empty' }, drainResults: [{
      status, cause, requestId: IDS.request, kind: 'card_manifests_changed',
      failure: { code: 'PROVIDER_UNAVAILABLE', phase: 'publish_objects', retryable: true },
    }] });
    const service = createWorkshopRegistryMaintenanceService({
      publication: port, loadCardManifests: async () => [], now: () => NOW,
    });
    await expect(service.runScheduledMaintenance()).rejects.toMatchObject({
      cause,
      code: status === 'failed' ? 'REGISTRY_MAINTENANCE_PUBLICATION_FAILED' : 'REGISTRY_MAINTENANCE_RECONCILIATION_REQUIRED',
    });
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

    await expect(service.runCardManifestReconciliation()).resolves.toMatchObject({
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
    }).runScheduledMaintenance()).resolves.toMatchObject({
      action: { kind: 'none', reason: 'descriptor_fresh' },
    });
    expect(port.prepareMaintenanceRequest).not.toHaveBeenCalled();
  });

  it('preserves historical V1 Index identity while normalizing its in-memory projection', async () => {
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
      current: { schemaVersion: 5, openingDirectory: null },
      identity: { canonicalJson: historical.canonicalJson },
    });
    await expect(createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v51],
      now: () => NOW,
    }).runScheduledMaintenance()).resolves.toMatchObject({
      action: { kind: 'none', reason: 'descriptor_fresh' },
    });
    expect(port.prepareMaintenanceRequest).not.toHaveBeenCalled();
  });

  it.each([
    { kind: 'card_manifests_changed', recovery: 'committed', content: true },
    { kind: 'card_manifests_changed', recovery: 'recovered', content: true },
    { kind: 'snapshot_renewal', recovery: 'committed', content: false },
    { kind: 'snapshot_renewal', recovery: 'recovered', content: false },
  ] as const)('reports content changes for $recovery $kind without confusing renewal with content', async ({
    kind, recovery, content,
  }) => {
    const v51 = await loadPublishedCardManifest('5.1.0');
    const index = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51], packages: [],
    });
    const port = createPort({
      base: await currentBase(index.verifiedIndex, NOW),
      drainResults: [{
        ...succeeded(kind, recovery),
        // A recovered commit can have changed=false but still owe invalidation.
        changed: recovery === 'committed',
      }],
    });

    const execution = await createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v51],
      now: () => NOW,
    }).runScheduledMaintenance();

    expect(execution).toMatchObject({
      initialDrain: { hasContentChanges: content, requestIds: [IDS.request] },
      action: { kind: 'none', reason: 'descriptor_fresh' },
    });
  });

  it('retains every completed drain identity for a combined refresh after maintenance', async () => {
    const v51 = await loadPublishedCardManifest('5.1.0');
    const base = await composeRegistryBootstrapBaseV1({ cardManifests: [v51], packages: [] });
    const secondRequest = '018f2000-0000-7000-8000-000000000003';
    const port = createPort({
      base: await currentBase(base.verifiedIndex, NOW),
      drainResults: [
        succeeded('card_manifests_changed', 'committed', true),
        { ...succeeded('snapshot_renewal', 'recovered'), requestId: secondRequest },
      ],
    });
    const execution = await createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v51],
      now: () => NOW,
    }).runScheduledMaintenance();
    expect(execution.initialDrain).toEqual({
      succeededCount: 2, recoveredCount: 1, hasMore: false, hasContentChanges: true,
      requestIds: [IDS.request, secondRequest],
    });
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
    }).runScheduledMaintenance()).resolves.toMatchObject({
      initialDrain: { hasContentChanges: false },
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

  it.each(['available', 'yanked', 'withdrawn'] as const)('allows retired conflict targets in %s history but still rejects missing dependencies', async (availability) => {
    const current = await loadPublishedCardManifest('5.1.0');
    const targetId = 'daoyuan.retired_component';
    const before = { ...current, components: [...current.components, {
      id: targetId, displayName: 'Retired component', description: '', required: false,
      memberEntryIds: [], dependencies: {}, conflicts: {},
    }] };
    const fixture = await packageFixture();
    for (const relation of ['conflicts', 'dependencies'] as const) {
      const release = { ...fixture.releases[0],
        availability: availability === 'yanked' ? 'yanked' as const : 'available' as const,
        counts: { ...fixture.releases[0].counts, dependencies: relation === 'dependencies' ? 2 : 1,
          conflicts: relation === 'conflicts' ? 1 : 0 },
        dependencies: { ...fixture.releases[0].dependencies, ...(relation === 'dependencies' ? { [targetId]: '^5.1.0' } : {}) },
        conflicts: relation === 'conflicts' ? { [targetId]: '^5.1.0' } : {},
      };
      const pkg = availability === 'withdrawn'
        ? { packageId: fixture.packageId, availability, releases: [{
            version: release.version, artifact: { sha256: release.artifact.sha256 },
            dependencies: release.dependencies, conflicts: release.conflicts,
          }] }
        : { ...fixture, releases: [release] };
      const base = await composeRegistryBootstrapBaseV1({ cardManifests: [before], packages: [pkg] });
      const port = createPort({ base: await currentBase(base.verifiedIndex),
        drainResults: [{ status: 'empty' }, succeeded()] });
      const execution = createWorkshopRegistryMaintenanceService({ publication: port,
        loadCardManifests: async () => [current], now: () => NOW,
      }).runCardManifestReconciliation();
      if (relation === 'conflicts') {
        await expect(execution).resolves.toMatchObject({ action: { kind: 'card_manifests_changed', generation: '2' } });
      } else {
        await expect(execution).rejects.toMatchObject({ code: 'REGISTRY_MAINTENANCE_CATALOG_INVALID' });
      }
    }
  });

  it('allows a historical conflict range to stop matching the retained component', async () => {
    const [v51, v52] = await Promise.all([loadPublishedCardManifest('5.1.0'), loadPublishedCardManifest('5.2.0')]);
    const componentId = v51.components.find((component) => !component.required
      && v52.components.some(({ id }) => id === component.id))?.id;
    if (!componentId) throw new Error('Expected a shared optional component');
    const fixture = await packageFixture();
    const pkg = { ...fixture, releases: [{ ...fixture.releases[0],
      counts: { ...fixture.releases[0].counts, conflicts: 1 }, conflicts: { [componentId]: '5.1.0' },
    }] };
    const base = await composeRegistryBootstrapBaseV1({ cardManifests: [v51, v52], packages: [pkg] });
    const port = createPort({ base: await currentBase(base.verifiedIndex), drainResults: [{ status: 'empty' }, succeeded()] });
    await expect(createWorkshopRegistryMaintenanceService({ publication: port,
      loadCardManifests: async () => [v52], now: () => NOW,
    }).runCardManifestReconciliation()).resolves.toMatchObject({ action: { kind: 'card_manifests_changed' } });
  });

  it('recomputes compatibility before upgrading a nonempty package directory', async () => {
    const [v51, v52] = await Promise.all([
      loadPublishedCardManifest('5.1.0'),
      loadPublishedCardManifest('5.2.0'),
    ]);
    const index = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51],
      packages: [await packageFixture()],
    });
    const base = await currentBase(index.verifiedIndex);
    const target = createRegistryCardManifestSetV1([v51, v52]);
    const port = createPort({
      base,
      drainResults: [{ status: 'empty' }, succeeded()],
    });

    await expect(createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v51, v52],
      now: () => NOW,
    }).runCardManifestReconciliation()).resolves.toMatchObject({
      action: {
        kind: 'card_manifests_changed',
        generation: '2',
      },
    });
    expect(port.prepareMaintenanceRequest).toHaveBeenCalledOnce();
    expect(port.prepareMaintenanceRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotencyPrefix: (
          `maintenance:v1:card-manifests:base:${base.descriptorHash}:target:${target.hash}`
        ),
        expectedHeadDescriptorHash: base.descriptorHash,
      }),
    );
  });

  it('upgrades compatible drift instead of renewing the old Index near expiry', async () => {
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
    const events: string[] = [];
    const port = createPort({
      base,
      drainResults: [{ status: 'empty' }, succeeded('card_manifests_changed')],
      events,
    });

    await expect(createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v51, v52],
      now: () => NOW,
    }).runCardManifestReconciliation()).resolves.toMatchObject({
      action: { kind: 'card_manifests_changed', generation: '2' },
    });

    expect(port.prepareMaintenanceRequest).toHaveBeenCalledOnce();
    const preparation = port.prepareMaintenanceRequest.mock.calls[0]![0];
    expect(preparation.expectedHeadDescriptorHash).toBe(base.descriptorHash);
    expect(registrySnapshotPublicationSourceCodec.decode(
      preparation.sourceEnvelope,
    ).data).toMatchObject({
      kind: 'card_manifests_changed',
      cardManifests: [
        { coreVersion: '5.1.0' },
        { coreVersion: '5.2.0' },
      ],
    });
    expect(events).not.toContain('renew');
  });

  it('does not renew across compatible drift while a bounded backlog remains', async () => {
    const [v51, v52] = await Promise.all([
      loadPublishedCardManifest('5.1.0'),
      loadPublishedCardManifest('5.2.0'),
    ]);
    const index = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51],
      packages: [await packageFixture()],
    });
    const events: string[] = [];
    const port = createPort({
      base: await currentBase(
        index.verifiedIndex,
        '2026-07-14T04:04:05.006Z',
      ),
      drainResults: Array.from(
        { length: WORKSHOP_REGISTRY_MAINTENANCE_MAX_INITIAL_DRAINS },
        () => succeeded('card_manifests_changed', 'committed', true),
      ),
      events,
    });

    await expect(createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v51, v52],
      now: () => NOW,
    }).runCardManifestReconciliation()).resolves.toMatchObject({
      initialDrain: {
        succeededCount: WORKSHOP_REGISTRY_MAINTENANCE_MAX_INITIAL_DRAINS,
        hasMore: true,
      },
      action: { kind: 'none', reason: 'backlog_remaining' },
    });

    expect(port.prepareMaintenanceRequest).not.toHaveBeenCalled();
    expect(events.filter((event) => event === 'drain')).toHaveLength(
      WORKSHOP_REGISTRY_MAINTENANCE_MAX_INITIAL_DRAINS,
    );
    expect(events).not.toContain('renew');
  });

  it('fails closed and never renews when drift is incompatible', async () => {
    const [v51, v52] = await Promise.all([
      loadPublishedCardManifest('5.1.0'),
      loadPublishedCardManifest('5.2.0'),
    ]);
    const index = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51],
      packages: await manifestSensitivePackageFixtures(),
    });
    const events: string[] = [];
    const port = createPort({
      base: await currentBase(
        index.verifiedIndex,
        '2026-07-14T04:04:05.006Z',
      ),
      drainResults: [{ status: 'empty' }],
      events,
    });

    await expect(createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v52],
      now: () => NOW,
    }).runCardManifestReconciliation()).rejects.toMatchObject({
      code: 'REGISTRY_MAINTENANCE_DRIFT_INCOMPATIBLE',
      cause: {
        code: 'REGISTRY_CARD_MANIFEST_DRIFT_INCOMPATIBLE',
        reason: 'release_incompatible',
      },
    });

    expect(port.prepareMaintenanceRequest).not.toHaveBeenCalled();
    expect(events).not.toContain('renew');
  });

  it('fails closed and exposes recomputation failure without signing either Index', async () => {
    const [v51, v52] = await Promise.all([
      loadPublishedCardManifest('5.1.0'),
      loadPublishedCardManifest('5.2.0'),
    ]);
    const index = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51],
      packages: [await packageFixture()],
    });
    const events: string[] = [];
    const port = createPort({
      base: await currentBase(
        index.verifiedIndex,
        '2026-07-14T04:04:05.006Z',
      ),
      drainResults: [{ status: 'empty' }],
      events,
    });
    const originalDigest = nativeSubtleForTest().digest.bind(
      nativeSubtleForTest(),
    );
    const digest = vi.spyOn(nativeSubtleForTest(), 'digest')
      .mockImplementationOnce(originalDigest)
      .mockRejectedValue(new Error('digest unavailable'));

    try {
      await expect(createWorkshopRegistryMaintenanceService({
        publication: port,
        loadCardManifests: async () => [v51, v52],
        now: () => NOW,
      }).runCardManifestReconciliation()).rejects.toMatchObject({
        code: 'REGISTRY_MAINTENANCE_DRIFT_RECOMPUTATION_FAILED',
        cause: {
          code: 'REGISTRY_CARD_MANIFEST_DRIFT_RECOMPUTATION_FAILED',
          reason: 'catalog_invalid',
        },
      });
    } finally {
      digest.mockRestore();
    }

    expect(port.prepareMaintenanceRequest).not.toHaveBeenCalled();
    expect(events).not.toContain('renew');
  });

  it('recovers an expired descriptor by renewing its verified Index', async () => {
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
      drainResults: [{ status: 'empty' }, succeeded('snapshot_renewal')],
    });

    await expect(createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v51],
      now: () => NOW,
    }).runScheduledMaintenance()).resolves.toMatchObject({
      action: { kind: 'snapshot_renewal', generation: '2' },
    });
    expect(port.prepareMaintenanceRequest).toHaveBeenCalledOnce();
  });

  it('rejects a descriptor that is not valid yet', async () => {
    const v51 = await loadPublishedCardManifest('5.1.0');
    const index = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51],
      packages: [await packageFixture()],
    });
    const port = createPort({
      base: await currentBase(
        index.verifiedIndex,
        '2026-07-22T03:04:05.006Z',
      ),
      drainResults: [{ status: 'empty' }],
    });

    await expect(createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v51],
      now: () => NOW,
    }).runScheduledMaintenance()).rejects.toMatchObject({
      code: 'REGISTRY_MAINTENANCE_CURRENT_INVALID',
      cause: { code: 'REGISTRY_SNAPSHOT_NOT_YET_VALID' },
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
    }).runScheduledMaintenance()).rejects.toMatchObject({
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
    }).runCardManifestReconciliation()).rejects.toBe(untrusted);
    expect(loadCardManifests).not.toHaveBeenCalled();
    expect(port.prepareMaintenanceRequest).not.toHaveBeenCalled();
  });

  it('reports exact-limit/no-more without claiming a fifth request', async () => {
    const v51 = await loadPublishedCardManifest('5.1.0');
    const index = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51],
      packages: [],
    });
    const events: string[] = [];
    const port = createPort({
      base: await currentBase(index.verifiedIndex),
      drainResults: [
        ...Array.from(
          { length: WORKSHOP_REGISTRY_MAINTENANCE_MAX_INITIAL_DRAINS - 1 },
          () => succeeded('card_manifests_changed', 'committed', true),
        ),
        succeeded(),
      ],
      events,
    });

    await expect(createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v51],
      now: () => NOW,
    }).runScheduledMaintenance()).resolves.toMatchObject({
      initialDrain: {
        succeededCount: WORKSHOP_REGISTRY_MAINTENANCE_MAX_INITIAL_DRAINS,
        recoveredCount: 0,
        hasMore: false,
      },
      action: { kind: 'none', reason: 'descriptor_fresh' },
    });
    expect(port.readMaintenanceBase).toHaveBeenCalledOnce();
    expect(events.filter((event) => event === 'drain')).toHaveLength(
      WORKSHOP_REGISTRY_MAINTENANCE_MAX_INITIAL_DRAINS,
    );
  });

  it('defers renewal while the bounded request drain still has backlog', async () => {
    const v51 = await loadPublishedCardManifest('5.1.0');
    const index = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51],
      packages: [],
    });
    const events: string[] = [];
    const port = createPort({
      base: await currentBase(
        index.verifiedIndex,
        '2026-07-14T04:04:05.006Z',
      ),
      drainResults: [
        ...Array.from(
          { length: WORKSHOP_REGISTRY_MAINTENANCE_MAX_INITIAL_DRAINS },
          () => succeeded('card_manifests_changed', 'committed', true),
        ),
        succeeded('snapshot_renewal', 'recovered', true),
      ],
      events,
    });

    await expect(createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v51],
      now: () => NOW,
    }).runScheduledMaintenance()).resolves.toMatchObject({
      initialDrain: {
        succeededCount: WORKSHOP_REGISTRY_MAINTENANCE_MAX_INITIAL_DRAINS,
        recoveredCount: 0,
        hasMore: true,
      },
      action: { kind: 'none', reason: 'backlog_remaining' },
    });
    // The consumer refreshes exactly these committed identities in one header.
    expect(WORKSHOP_REGISTRY_MAINTENANCE_MAX_INITIAL_DRAINS).toBeLessThanOrEqual(
      REGISTRY_CONSUMER_CACHE_REFRESH_MAX_REQUESTS,
    );
    expect(port.prepareMaintenanceRequest).not.toHaveBeenCalled();
    expect(events.filter((event) => event === 'drain')).toHaveLength(
      WORKSHOP_REGISTRY_MAINTENANCE_MAX_INITIAL_DRAINS,
    );
    expect(events).not.toContain('renew');
  });

  it('names the blocking head and stops before reading the base when the drain is blocked', async () => {
    const v51 = await loadPublishedCardManifest('5.1.0');
    const index = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51],
      packages: [],
    });
    const blocked = Object.freeze({
      status: 'blocked',
      requestId: IDS.request,
      kind: 'release_published',
      reason: 'release_workflow',
      leaseExpiresAt: '2026-07-21T03:14:05.006Z',
    } as const);
    const port = createPort({
      base: await currentBase(index.verifiedIndex),
      drainResults: [
        succeeded('card_manifests_changed', 'committed', true),
        blocked,
      ],
    });

    const failure = await createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v51],
      now: () => NOW,
    }).runScheduledMaintenance().catch((error: unknown) => error);

    expect(failure).toMatchObject({ code: 'REGISTRY_MAINTENANCE_QUEUE_BLOCKED' });
    expect((failure as Error).cause).toBeInstanceOf(
      RegistryMetadataQueueBlockedError,
    );
    expect((failure as Error).cause).toMatchObject({ blocked });
    expect(port.readMaintenanceBase).not.toHaveBeenCalled();
    expect(port.prepareMaintenanceRequest).not.toHaveBeenCalled();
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
    }).runCardManifestReconciliation()).resolves.toMatchObject({
      initialDrain: { succeededCount: 1, recoveredCount: 1 },
      action: { kind: 'none' },
    });
  });

  it('converges by desired set across an A to B to A history', async () => {
    const [v51, v52] = await Promise.all([
      loadPublishedCardManifest('5.1.0'),
      loadPublishedCardManifest('5.2.0'),
    ]);
    const setA = createRegistryCardManifestSetV1([v51]);
    const setB = createRegistryCardManifestSetV1([v51, v52]);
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
    }).runCardManifestReconciliation()).resolves.toMatchObject({
      action: { kind: 'card_manifests_changed' },
    });
    await expect(createWorkshopRegistryMaintenanceService({
      publication: backToA,
      loadCardManifests: async () => [v51],
      now: () => NOW,
    }).runCardManifestReconciliation()).resolves.toMatchObject({
      action: { kind: 'card_manifests_changed' },
    });

    const toBPreparation = toB.prepareMaintenanceRequest.mock.calls[0]![0];
    const backToAPreparation = backToA.prepareMaintenanceRequest.mock.calls[0]![0];
    expect(toBPreparation.idempotencyPrefix).toBe(
      `maintenance:v1:card-manifests:base:${baseA.descriptorHash}:target:${setB.hash}`,
    );
    expect(backToAPreparation.idempotencyPrefix).toBe(
      `maintenance:v1:card-manifests:base:${baseB.descriptorHash}:target:${setA.hash}`,
    );
    expect(registrySnapshotPublicationSourceCodec.decode(
      backToAPreparation.sourceEnvelope,
    ).data).toMatchObject({
      kind: 'card_manifests_changed',
      cardManifests: [{ coreVersion: '5.1.0' }],
    });
  });
});
