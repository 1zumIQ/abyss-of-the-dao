import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import { createHash, generateKeyPairSync } from 'node:crypto';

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
} from '@daoyuan/registry/domain/snapshot-publication';

import { composeRegistryBootstrapBaseV1 } from './index-composer';
import {
  createRegistryCardManifestSetV1,
  createWorkshopRegistryMaintenanceService,
  type RegistryMaintenanceBaseV1,
  type RegistryMaintenancePreparedRequestV1,
  type WorkshopRegistryMaintenancePublicationPort,
} from './maintenance';
import type { RegistryQueueWriteResult } from './metadata-queue';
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
): Extract<RegistryQueueWriteResult, { status: 'succeeded' }> {
  return Object.freeze({
    status: 'succeeded',
    requestId: IDS.request,
    kind,
    generation: '2',
    recovery: 'committed',
  });
}

function createPort(input: Readonly<{
  base: RegistryMaintenanceBaseV1;
  writeResults: RegistryQueueWriteResult[];
  events?: string[];
}>): WorkshopRegistryMaintenancePublicationPort & Readonly<{
  prepareMaintenanceRequest: ReturnType<typeof vi.fn>;
  readMaintenanceBase: ReturnType<typeof vi.fn>;
}> {
  const writeResults = [...input.writeResults];
  const events = input.events ?? [];
  const prepareMaintenanceRequest = vi.fn(async ({ sourceEnvelope }) => {
    events.push(`prepare:${registrySnapshotPublicationSourceCodec.decode(sourceEnvelope).data.kind}`);
    return Object.freeze({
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
    publishRequest: async (requestId) => {
      events.push(`publish:${requestId}`);
      return writeResults.shift() ?? { status: 'unchanged' };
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

  it('bootstraps a CardManifest-only Registry as one durable generation', async () => {
    const v51 = await loadPublishedCardManifest('5.1.0');
    const events: string[] = [];
    const port = createPort({
      base: { kind: 'empty' },
      writeResults: [succeeded()],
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
      'read-base',
      'prepare:card_manifests_changed',
      `publish:${IDS.request}`,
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
      writeResults: [],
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

  it('renews inside 24 hours while binding the exact historical V1 Index bytes', async () => {
    const v51 = await loadPublishedCardManifest('5.1.0');
    const historical = encodeRegistryCanonicalJson(registryIndexWireSchemaV1, {
      schemaVersion: 1,
      cardManifests: [v51],
      packages: [],
    });
    const verifiedIndex = await verifyRegistryIndexCanonicalBytes(historical.bytes);
    const base = await currentBase(
      verifiedIndex,
      '2026-07-14T04:04:05.006Z',
    );
    const port = createPort({
      base,
      writeResults: [succeeded('snapshot_renewal')],
    });

    await expect(createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v51],
      now: () => NOW,
    }).runScheduledMaintenance()).resolves.toMatchObject({
      action: { kind: 'snapshot_renewal', generation: '2' },
    });
    const preparation = port.prepareMaintenanceRequest.mock.calls[0]![0];
    expect(preparation.expectedHeadDescriptorHash).toBe(base.descriptorHash);
    expect(registrySnapshotPublicationSourceCodec.decode(
      preparation.sourceEnvelope,
    ).data).toEqual({
      kind: 'snapshot_renewal',
      indexIdentity: {
        sha256: createHash('sha256').update(historical.bytes).digest('hex'),
        byteLength: historical.bytes.byteLength,
      },
    });
  });

  it.each(['available', 'yanked', 'withdrawn'] as const)('reads retired component relations in %s history as resolution does', async (availability) => {
    const current = await loadPublishedCardManifest('5.1.0');
    const targetId = 'daoyuan.retired_component';
    const before = { ...current, components: [...current.components, {
      id: targetId, displayName: 'Retired component', description: '', required: false,
      memberEntryIds: [], dependencies: {}, conflicts: {},
    }] };
    const fixture = await packageFixture();
    // A component conflict only makes the release ineligible; a component
    // dependency requires the core with its signed range.
    for (const [relation, range, accepted] of [
      ['conflicts', '^5.1.0', true],
      ['dependencies', '^5.1.0', true],
      ['dependencies', '^5.3.0', false],
    ] as const) {
      const release = { ...fixture.releases[0],
        availability: availability === 'yanked' ? 'yanked' as const : 'available' as const,
        counts: { ...fixture.releases[0].counts, dependencies: relation === 'dependencies' ? 2 : 1,
          conflicts: relation === 'conflicts' ? 1 : 0 },
        dependencies: { ...fixture.releases[0].dependencies, ...(relation === 'dependencies' ? { [targetId]: range } : {}) },
        conflicts: relation === 'conflicts' ? { [targetId]: range } : {},
      };
      const pkg = availability === 'withdrawn'
        ? { packageId: fixture.packageId, availability, releases: [{
            version: release.version, artifact: { sha256: release.artifact.sha256 },
            dependencies: release.dependencies, conflicts: release.conflicts,
          }] }
        : { ...fixture, releases: [release] };
      const base = await composeRegistryBootstrapBaseV1({ cardManifests: [before], packages: [pkg] });
      const port = createPort({ base: await currentBase(base.verifiedIndex),
        writeResults: [succeeded()] });
      const execution = createWorkshopRegistryMaintenanceService({ publication: port,
        loadCardManifests: async () => [current], now: () => NOW,
      }).runCardManifestReconciliation();
      if (accepted) {
        await expect(execution).resolves.toMatchObject({ action: { kind: 'card_manifests_changed', generation: '2' } });
      } else {
        await expect(execution).rejects.toMatchObject({
          code: 'REGISTRY_MAINTENANCE_DRIFT_INCOMPATIBLE',
        });
        expect(port.prepareMaintenanceRequest).not.toHaveBeenCalled();
      }
    }
  });

  it('provides built-in injection for a character-injection component dependency', async () => {
    const [v51, v52] = await Promise.all([loadPublishedCardManifest('5.1.0'), loadPublishedCardManifest('5.2.0')]);
    const fixture = await packageFixture();
    const dependent = { ...fixture, releases: [{ ...fixture.releases[0],
      counts: { ...fixture.releases[0].counts, dependencies: 1 },
      dependencies: { 'daoyuan.regex.workshop_character_injection': '^5.1.0' },
    }] };
    const characterPool = {
      packageId: 'dlc:daoyuan.workshop_character_pool',
      type: 'dlc',
      availability: 'available',
      publisher: null,
      releases: [{ ...fixture.releases[0],
        version: '5.1.0',
        displayName: 'Workshop character pool',
        dependencies: { 'daoyuan.core': '5.1.0' },
        releaseDocument: { ...fixture.releases[0].releaseDocument,
          pathname: 'packages/018f2000-0000-7000-8000-000000000004/releases/5.1.0/release-document.json' },
        artifact: { ...fixture.releases[0].artifact, sha256: 'c'.repeat(64) },
      }],
    } as const;
    const reconcile = async (packages: readonly unknown[]) => {
      const base = await composeRegistryBootstrapBaseV1({ cardManifests: [v51], packages } as never);
      return createWorkshopRegistryMaintenanceService({
        publication: createPort({ base: await currentBase(base.verifiedIndex), writeResults: [succeeded()] }),
        loadCardManifests: async () => [v51, v52], now: () => NOW,
      }).runCardManifestReconciliation();
    };

    await expect(reconcile([dependent])).resolves.toMatchObject({
      action: { kind: 'card_manifests_changed', generation: '2' },
    });
    const withdrawnCharacterPool = {
      packageId: characterPool.packageId,
      availability: 'withdrawn',
      releases: characterPool.releases.map((release) => ({
        version: release.version,
        artifact: { sha256: release.artifact.sha256 },
        dependencies: release.dependencies,
        conflicts: release.conflicts,
      })),
    } as const;
    await expect(reconcile([withdrawnCharacterPool, dependent])).resolves.toMatchObject({
      action: { kind: 'card_manifests_changed', generation: '2' },
    });
    // No Registry may publish the built-in ID.
    await expect(reconcile([characterPool, dependent])).rejects.toMatchObject({
      code: 'REGISTRY_MAINTENANCE_DRIFT_RECOMPUTATION_FAILED',
    });
  });

  it('rejects an unsupported core range despite a nonmatching component conflict', async () => {
    const [v51, v52] = await Promise.all([loadPublishedCardManifest('5.1.0'), loadPublishedCardManifest('5.2.0')]);
    const componentId = v51.components.find((component) => !component.required
      && v52.components.some(({ id }) => id === component.id))?.id;
    if (!componentId) throw new Error('Expected a shared optional component');
    const fixture = await packageFixture();
    const pkg = { ...fixture, releases: [{ ...fixture.releases[0],
      counts: { ...fixture.releases[0].counts, conflicts: 1 },
      dependencies: { 'daoyuan.core': '^9.0.0' },
      conflicts: { [componentId]: '5.1.0' },
    }] };
    const base = await composeRegistryBootstrapBaseV1({ cardManifests: [v51, v52], packages: [pkg] });
    const port = createPort({ base: await currentBase(base.verifiedIndex), writeResults: [succeeded()] });
    await expect(createWorkshopRegistryMaintenanceService({ publication: port,
      loadCardManifests: async () => [v52], now: () => NOW,
    }).runCardManifestReconciliation()).rejects.toMatchObject({ code: 'REGISTRY_MAINTENANCE_DRIFT_INCOMPATIBLE' });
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
      writeResults: [succeeded()],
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

  it('upgrades script-bearing drift instead of renewing the old Index near expiry', async () => {
    const [v51, v54] = await Promise.all([
      loadPublishedCardManifest('5.1.0'),
      loadPublishedCardManifest('5.4.0'),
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
      writeResults: [succeeded('card_manifests_changed')],
    });

    await expect(createWorkshopRegistryMaintenanceService({
      publication: port,
      loadCardManifests: async () => [v51, v54],
      now: () => NOW,
    }).runCardManifestReconciliation()).resolves.toMatchObject({
      action: { kind: 'card_manifests_changed', generation: '2' },
    });

    expect(port.prepareMaintenanceRequest).toHaveBeenCalledOnce();
    const preparation = port.prepareMaintenanceRequest.mock.calls[0]![0];
    expect(preparation.expectedHeadDescriptorHash).toBe(base.descriptorHash);
    expect(registrySnapshotPublicationSourceCodec.decode(
      preparation.sourceEnvelope,
    ).data).toEqual({
      kind: 'card_manifests_changed',
      cardManifests: [v51, v54],
    });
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
    const port = createPort({
      base: await currentBase(
        index.verifiedIndex,
        '2026-07-14T04:04:05.006Z',
      ),
      writeResults: [],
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
    const port = createPort({
      base: await currentBase(
        index.verifiedIndex,
        '2026-07-14T04:04:05.006Z',
      ),
      writeResults: [],
    });
    const digest = vi.spyOn(nativeSubtleForTest(), 'digest')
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
      writeResults: [succeeded('snapshot_renewal')],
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
      writeResults: [],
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

  it('rejects a verified Index that belongs to a different descriptor', async () => {
    const [v51, v52] = await Promise.all([
      loadPublishedCardManifest('5.1.0'),
      loadPublishedCardManifest('5.2.0'),
    ]);
    const index = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51],
      packages: [await packageFixture()],
    });
    const otherIndex = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51, v52],
      packages: [await packageFixture()],
    });
    const base = await currentBase(
      index.verifiedIndex,
      '2026-07-14T04:04:05.006Z',
    );
    const port = createPort({
      base: Object.freeze({
        ...base,
        verifiedIndex: otherIndex.verifiedIndex,
      }),
      writeResults: [],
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
      writeResults: [],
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
      writeResults: [succeeded()],
    });
    const backToA = createPort({
      base: baseB,
      writeResults: [succeeded()],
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
