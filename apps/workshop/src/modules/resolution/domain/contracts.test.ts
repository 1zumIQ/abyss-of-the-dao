import { describe, expect, it } from 'vitest';
import { cardComponentIdSchema } from '@daoyuan/catalog-data/workshop-card-manifests';

import {
  ResolverVersion,
  cardComponentIdSchemaV1,
  resolverIssueCodeSchemaV1,
  resolverIssueSchemaV1,
  resolverRequestCodec,
  resolverRequestDataSchemaV1,
  resolvedResponseDataSchemaV1,
  resolverResponseCodec,
  resolverResponseDataSchemaV1,
  selectableCardComponentIdSchemaV1,
  trustedCatalogSnapshotCodec,
  trustedCatalogSnapshotDataSchemaV2,
  type ResolverRequestDataV1,
  type ResolvedResponseDataV1,
  type ResolverResponseDataV1,
  type TrustedCatalogSnapshotDataV1,
  type TrustedCatalogSnapshotDataV2,
} from './contracts';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow` as const;
const packageEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const builtinEntryId = 'daoyuan.worldbook.core_lore';
const artifactSha256 = 'b'.repeat(64);
const cardManifestHash = `sha256:${'c'.repeat(64)}` as const;
const blobId = `sha256:${'d'.repeat(64)}` as const;

function createRequest(): ResolverRequestDataV1 {
  return {
    cardDataName: '道渊 5.2',
    enabledComponentIds: ['daoyuan.worldbook.core'],
    disabledComponentIds: [],
    packages: [{
      id: packageId,
      selection: {
        kind: 'pin',
        version: '1.0.0',
        artifactSha256,
      },
    }],
    candidateSelections: [],
    disabledPackages: [],
    entryPolicies: [{
      ownerId: 'daoyuan.worldbook.core',
      policy: {
        kind: 'preserve-current',
        source: {
          kind: 'component',
          coreVersion: '5.2.0',
          cardManifestHash,
        },
        entries: [{ entryId: builtinEntryId, enabled: true }],
      },
    }, {
      ownerId: packageId,
      policy: {
        kind: 'preserve-current',
        source: {
          kind: 'package',
          version: '1.0.0',
          artifactSha256,
        },
        entries: [{ entryId: packageEntryId, enabled: false }],
      },
    }],
  };
}

function createCatalog(): TrustedCatalogSnapshotDataV1 {
  return {
    cardManifests: [{
      coreVersion: '5.2.0',
      cardManifestHash,
      components: [{
        id: 'daoyuan.core',
        required: true,
        dependencies: {},
        conflicts: {},
        entries: [],
      }, {
        id: 'daoyuan.worldbook.core',
        required: false,
        dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
        conflicts: {},
        entries: [{
          entryId: builtinEntryId,
          kind: 'worldbook',
          defaultEnabled: true,
        }],
      }],
    }],
    packages: [{
      availability: 'available',
      id: packageId,
      type: 'mod',
      releases: [{
        version: '1.0.0',
        artifactSha256,
        blobIds: [blobId],
        dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
        conflicts: {},
        entries: [{
          entryId: packageEntryId,
          kind: 'worldbook',
          defaultEnabled: true,
        }],
      }],
    }],
  };
}

function createCatalogV2(): TrustedCatalogSnapshotDataV2 {
  return trustedCatalogSnapshotCodec.encode(createCatalog()).data;
}

const noCompatibleReleaseIssue = {
  code: 'NO_COMPATIBLE_RELEASE' as const,
  message: 'No compatible release was found',
  decisionTrail: [],
  dependencyPath: [],
  packageId,
};

function createResolvedResponse(): ResolvedResponseDataV1 {
  return {
    status: 'resolved',
    resolverVersion: ResolverVersion,
    core: {
      id: 'daoyuan.core',
      version: '5.2.0',
      cardManifestHash,
    },
    components: [
      {
        id: 'daoyuan.core',
        required: true,
        enabled: true,
        effectiveVersion: '5.2.0',
      },
      {
        id: 'daoyuan.worldbook.core',
        required: false,
        enabled: true,
        effectiveVersion: '5.2.0',
      },
    ],
    packages: [{
      id: packageId,
      type: 'mod',
      version: '1.0.0',
      artifactSha256,
      blobIds: [blobId],
      selection: {
        kind: 'constrained',
        rejectedHigherCandidates: [{
          version: '2.0.0',
          issues: [noCompatibleReleaseIssue],
        }],
      },
    }],
    disabledPackages: [],
    entryStates: [{
      owner: { kind: 'package', id: packageId },
      entryId: packageEntryId,
      kind: 'worldbook',
      enabled: false,
    }],
    loadOrder: [
      { kind: 'component', id: 'daoyuan.core' },
      { kind: 'component', id: 'daoyuan.worldbook.core' },
      { kind: 'package', id: packageId },
    ],
  };
}

function createDisabledResolvedResponse(): ResolvedResponseDataV1 {
  const response = createResolvedResponse();
  const selectedPackage = response.packages[0];

  return {
    ...response,
    components: response.components.map((component) => (
      component.id === 'daoyuan.worldbook.core'
        ? { ...component, enabled: false }
        : component
    )),
    packages: [],
    disabledPackages: [{
      id: selectedPackage.id,
      type: selectedPackage.type,
      version: selectedPackage.version,
      artifactSha256: selectedPackage.artifactSha256,
      blobIds: selectedPackage.blobIds,
    }],
    entryStates: [{
      owner: { kind: 'component', id: 'daoyuan.worldbook.core' },
      entryId: builtinEntryId,
      kind: 'worldbook',
      enabled: false,
    }, {
      ...response.entryStates[0],
      enabled: false,
    }],
    loadOrder: [{ kind: 'component', id: 'daoyuan.core' }],
  };
}

describe('resolver request contract', () => {
  it('reuses the shared extensible CardComponent ID contract', () => {
    expect(cardComponentIdSchemaV1).toBe(cardComponentIdSchema);
    expect(cardComponentIdSchemaV1.safeParse('daoyuan.future.component').success).toBe(true);
    expect(selectableCardComponentIdSchemaV1.safeParse('daoyuan.future.component').success)
      .toBe(true);
    expect(selectableCardComponentIdSchemaV1.safeParse('daoyuan.core').success).toBe(false);
  });

  it('round-trips the current envelope and strips same-version additive fields', () => {
    const request = createRequest();
    expect(resolverRequestCodec.decodeJson(resolverRequestCodec.encodeJson(request))).toEqual({
      schemaVersion: 1,
      data: request,
    });

    const decoded = resolverRequestCodec.decode({
      schemaVersion: 1,
      futureEnvelopeField: true,
      data: {
        ...request,
        futureDataField: true,
        packages: [{
          ...request.packages[0],
          futurePackageField: true,
          selection: {
            ...request.packages[0].selection,
            futureSelectionField: true,
          },
        }],
        candidateSelections: [{
          id: `dlc:daoyuan.future_candidate`,
          selection: {
            kind: 'solve',
            futureSelectionField: true,
          },
          futureCandidateField: true,
        }],
      },
    });

    expect(decoded).toEqual({
      schemaVersion: 1,
      data: {
        ...request,
        candidateSelections: [{
          id: 'dlc:daoyuan.future_candidate',
          selection: { kind: 'solve' },
        }],
      },
    });
  });

  it('rejects future envelopes, duplicate IDs, and an explicit core toggle', () => {
    expect(resolverRequestCodec.safeDecode({
      schemaVersion: 2,
      data: createRequest(),
    }).success).toBe(false);

    const request = createRequest();
    expect(resolverRequestDataSchemaV1.safeParse({
      ...request,
      enabledComponentIds: [
        'daoyuan.worldbook.core',
        'daoyuan.worldbook.core',
      ],
    }).success).toBe(false);
    expect(resolverRequestDataSchemaV1.safeParse({
      ...request,
      packages: [request.packages[0], request.packages[0]],
    }).success).toBe(false);
    expect(resolverRequestDataSchemaV1.safeParse({
      ...request,
      enabledComponentIds: ['daoyuan.core'],
    }).success).toBe(false);
    expect(resolverRequestDataSchemaV1.safeParse({
      ...request,
      disabledComponentIds: ['daoyuan.core'],
    }).success).toBe(false);
    expect(resolverRequestDataSchemaV1.safeParse({
      ...request,
      disabledComponentIds: [
        'daoyuan.worldbook.core',
        'daoyuan.worldbook.core',
      ],
    }).success).toBe(false);
    expect(resolverRequestDataSchemaV1.safeParse({
      ...request,
      disabledComponentIds: ['daoyuan.worldbook.core'],
    }).success).toBe(false);
    expect(resolverRequestDataSchemaV1.safeParse({
      ...request,
      disabledPackages: [{ id: packageId, version: '1.0.0', artifactSha256 }],
    }).success).toBe(false);
    expect(resolverRequestDataSchemaV1.safeParse({
      ...request,
      candidateSelections: [request.packages[0]],
    }).success).toBe(false);
    expect(resolverRequestDataSchemaV1.safeParse({
      ...request,
      packages: [],
      candidateSelections: [request.packages[0], request.packages[0]],
    }).success).toBe(false);
    expect(resolverRequestDataSchemaV1.safeParse({
      ...request,
      packages: [],
      candidateSelections: [request.packages[0]],
      disabledPackages: [{ id: packageId, version: '1.0.0', artifactSha256 }],
    }).success).toBe(false);
  });

  it('defaults additive intent lists for existing V1 envelopes', () => {
    const legacyRequest = {
      ...createRequest(),
      disabledComponentIds: undefined,
      candidateSelections: undefined,
      disabledPackages: undefined,
    };
    const decoded = resolverRequestCodec.decode({
      schemaVersion: 1,
      data: legacyRequest,
    }).data;
    expect(decoded.disabledComponentIds).toEqual([]);
    expect(decoded.candidateSelections).toEqual([]);
    expect(decoded.disabledPackages).toEqual([]);
  });

  it('supports reset and explicit package-release migration policies', () => {
    const request = createRequest();
    expect(resolverRequestDataSchemaV1.safeParse({
      ...request,
      packages: [{ id: packageId, selection: { kind: 'solve' } }],
      entryPolicies: [{
        ownerId: 'daoyuan.worldbook.core',
        policy: { kind: 'reset-to-defaults' },
      }, {
        ownerId: packageId,
        policy: {
          kind: 'migrate-package-release',
          fromVersion: '1.0.0',
          fromArtifactSha256: artifactSha256,
          entries: [{ entryId: packageEntryId, enabled: false }],
        },
      }],
    }).success).toBe(true);
  });
});

describe('trusted resolver catalog contract', () => {
  it('writes only V2 and round-trips a strict trusted snapshot', () => {
    const legacyCatalog = createCatalog();
    const encoded = trustedCatalogSnapshotCodec.encode(legacyCatalog);

    expect(encoded).toEqual({
      schemaVersion: 2,
      data: expect.objectContaining({
        packages: [expect.objectContaining({
          releases: [expect.objectContaining({ availability: 'available' })],
        })],
      }),
    });
    expect(trustedCatalogSnapshotCodec.decodeJson(
      trustedCatalogSnapshotCodec.encodeJson(legacyCatalog),
    )).toEqual(encoded);
  });

  it('migrates V1 releases as historically available without mutating the input', () => {
    const catalog = createCatalog();
    const before = structuredClone(catalog);
    const decoded = trustedCatalogSnapshotCodec.decode({
      schemaVersion: 1,
      data: catalog,
    });

    expect(decoded.schemaVersion).toBe(2);
    expect(decoded.data.packages[0]?.releases[0]?.availability).toBe('available');
    expect(catalog).toEqual(before);

    const availablePackage = catalog.packages[0];
    if (!availablePackage || availablePackage.availability !== 'available') {
      throw new Error('Expected an available package fixture');
    }
    const deleted = trustedCatalogSnapshotCodec.decode({
      schemaVersion: 1,
      data: {
        ...catalog,
        packages: [{
          availability: 'unavailable',
          id: availablePackage.id,
          type: availablePackage.type,
          reason: 'soft_deleted',
          releases: availablePackage.releases,
        }],
      },
    });
    expect(deleted.data.packages[0]?.releases[0]?.availability).toBe('available');
  });

  it('strips additive fields throughout the ordinary versioned envelope', () => {
    const catalog = createCatalogV2();
    const currentPackage = catalog.packages[0];
    const currentManifest = catalog.cardManifests[0];
    if (!currentPackage || !currentManifest) {
      throw new Error('Expected complete trusted catalog fixtures');
    }
    const decoded = trustedCatalogSnapshotCodec.decode({
      schemaVersion: 2,
      unexpected: true,
      data: {
        ...catalog,
        extension: true,
        cardManifests: [{
          ...currentManifest,
          extension: true,
          components: currentManifest.components.map((component) => ({
            ...component,
            extension: true,
            entries: component.entries.map((entry) => ({
              ...entry,
              extension: true,
            })),
          })),
        }],
        packages: [{
          ...currentPackage,
          extension: true,
          releases: currentPackage.releases.map((release) => ({
            ...release,
            extension: true,
            entries: release.entries.map((entry) => ({
              ...entry,
              extension: true,
            })),
          })),
        }],
      },
    });

    expect(decoded).toEqual({ schemaVersion: 2, data: catalog });
  });

  it('rejects future versions and duplicate trusted identities', () => {
    const catalog = createCatalogV2();
    expect(trustedCatalogSnapshotCodec.safeDecode({
      schemaVersion: 3,
      data: catalog,
    }).success).toBe(false);
    expect(trustedCatalogSnapshotDataSchemaV2.safeParse({
      ...catalog,
      cardManifests: [catalog.cardManifests[0], catalog.cardManifests[0]],
    }).success).toBe(false);
    expect(trustedCatalogSnapshotDataSchemaV2.safeParse({
      ...catalog,
      packages: [catalog.packages[0], catalog.packages[0]],
    }).success).toBe(false);
  });

  it('requires an explicit known release availability in V2', () => {
    const catalog = createCatalogV2();
    const availablePackage = catalog.packages[0];
    if (!availablePackage || availablePackage.availability !== 'available') {
      throw new Error('Expected an available package fixture');
    }
    const releaseWithoutAvailability: Partial<
      (typeof availablePackage.releases)[number]
    > = { ...availablePackage.releases[0] };
    delete releaseWithoutAvailability.availability;

    expect(trustedCatalogSnapshotCodec.safeDecode({
      schemaVersion: 2,
      data: {
        ...catalog,
        packages: [{ ...availablePackage, releases: [releaseWithoutAvailability] }],
      },
    }).success).toBe(false);
    expect(trustedCatalogSnapshotCodec.safeDecode({
      schemaVersion: 2,
      data: {
        ...catalog,
        packages: [{
          ...availablePackage,
          releases: [{ ...availablePackage.releases[0], availability: 'withdrawn' }],
        }],
      },
    }).success).toBe(false);
    expect(trustedCatalogSnapshotDataSchemaV2.safeParse({
      ...catalog,
      packages: [{
        ...availablePackage,
        releases: [{ ...availablePackage.releases[0], availability: 'yanked' }],
      }],
    }).success).toBe(true);
    expect(trustedCatalogSnapshotDataSchemaV2.safeParse({
      ...catalog,
      packages: [{
        ...availablePackage,
        releases: [
          availablePackage.releases[0],
          { ...availablePackage.releases[0], availability: 'yanked' },
        ],
      }],
    }).success).toBe(false);
  });

  it('requires exact package namespaces and a required core component', () => {
    const catalog = createCatalogV2();
    expect(trustedCatalogSnapshotDataSchemaV2.safeParse({
      ...catalog,
      packages: [{ ...catalog.packages[0], type: 'dlc' }],
    }).success).toBe(false);
    expect(trustedCatalogSnapshotDataSchemaV2.safeParse({
      ...catalog,
      cardManifests: [{
        ...catalog.cardManifests[0],
        components: catalog.cardManifests[0].components.slice(1),
      }],
    }).success).toBe(false);
    expect(trustedCatalogSnapshotDataSchemaV2.safeParse({
      ...catalog,
      cardManifests: [{
        ...catalog.cardManifests[0],
        components: catalog.cardManifests[0].components.map((component) => (
          component.id === 'daoyuan.worldbook.core'
            ? { ...component, required: true }
            : component
        )),
      }],
    }).success).toBe(false);
    expect(trustedCatalogSnapshotDataSchemaV2.safeParse({
      ...catalog,
      cardManifests: [{
        ...catalog.cardManifests[0],
        cardManifestHash: 'c'.repeat(64),
      }],
    }).success).toBe(false);
  });

  it('retains immutable releases for soft-deleted package snapshots', () => {
    const catalog = createCatalogV2();
    const releases = catalog.packages[0]?.availability === 'available'
      ? catalog.packages[0].releases
      : [];
    expect(trustedCatalogSnapshotDataSchemaV2.safeParse({
      ...catalog,
      packages: [{
        availability: 'unavailable',
        id: packageId,
        type: 'mod',
        reason: 'soft_deleted',
        releases: [],
      }],
    }).success).toBe(false);
    expect(trustedCatalogSnapshotDataSchemaV2.safeParse({
      ...catalog,
      packages: [{
        availability: 'unavailable',
        id: packageId,
        type: 'mod',
        reason: 'not_published',
        releases: [],
      }],
    }).success).toBe(true);
    expect(trustedCatalogSnapshotDataSchemaV2.safeParse({
      ...catalog,
      packages: [{
        availability: 'unavailable',
        id: packageId,
        type: 'mod',
        reason: 'not_published',
        releases,
      }],
    }).success).toBe(false);
  });
});

describe('resolver response contract', () => {
  it('round-trips an exact resolved selection and strips additive wire fields', () => {
    const response = createResolvedResponse();
    expect(resolverResponseCodec.decodeJson(
      resolverResponseCodec.encodeJson(response),
    )).toEqual({ schemaVersion: 1, data: response });

    if (response.status !== 'resolved') {
      throw new Error('Expected a resolved fixture');
    }
    const decoded = resolverResponseCodec.decode({
      schemaVersion: 1,
      futureEnvelopeField: true,
      data: {
        ...response,
        futureResponseField: true,
        packages: [{ ...response.packages[0], futurePackageField: true }],
      },
    });
    expect(decoded).toEqual({ schemaVersion: 1, data: response });

    const legacyDecoded = resolverResponseCodec.decode({
      schemaVersion: 1,
      data: { ...response, disabledPackages: undefined },
    });
    expect(legacyDecoded.data.status).toBe('resolved');
    if (legacyDecoded.data.status !== 'resolved') {
      throw new Error('Expected a resolved legacy response');
    }
    expect(legacyDecoded.data.disabledPackages).toEqual([]);
  });

  it('rejects duplicate selected nodes and future response envelopes', () => {
    const response = createResolvedResponse();
    if (response.status !== 'resolved') {
      throw new Error('Expected a resolved fixture');
    }
    expect(resolverResponseDataSchemaV1.safeParse({
      ...response,
      loadOrder: [response.loadOrder[0], response.loadOrder[0]],
    }).success).toBe(false);
    expect(resolverResponseDataSchemaV1.safeParse({
      ...response,
      packages: [response.packages[0], response.packages[0]],
    }).success).toBe(false);
    expect(resolverResponseCodec.safeDecode({
      schemaVersion: 2,
      data: response,
    }).success).toBe(false);
  });

  it('requires an enabled required core and core-matched component versions', () => {
    const response = createResolvedResponse();
    const [core, component] = response.components;

    expect(resolvedResponseDataSchemaV1.safeParse({
      ...response,
      components: [component],
    }).success).toBe(false);
    expect(resolvedResponseDataSchemaV1.safeParse({
      ...response,
      components: [{ ...core, required: false }, component],
    }).success).toBe(false);
    expect(resolvedResponseDataSchemaV1.safeParse({
      ...response,
      components: [{ ...core, enabled: false }, component],
    }).success).toBe(false);
    expect(resolvedResponseDataSchemaV1.safeParse({
      ...response,
      components: [core, { ...component, effectiveVersion: '5.3.0' }],
    }).success).toBe(false);
  });

  it('requires load order to cover exactly enabled components and active packages', () => {
    const response = createResolvedResponse();

    expect(resolvedResponseDataSchemaV1.safeParse({
      ...response,
      loadOrder: response.loadOrder.filter(({ id }) => id !== packageId),
    }).success).toBe(false);
    expect(resolvedResponseDataSchemaV1.safeParse({
      ...response,
      loadOrder: [
        ...response.loadOrder,
        { kind: 'component', id: 'daoyuan.regex.core' },
      ],
    }).success).toBe(false);

    const disabled = createDisabledResolvedResponse();
    expect(resolvedResponseDataSchemaV1.safeParse({
      ...disabled,
      loadOrder: [
        ...disabled.loadOrder,
        { kind: 'component', id: 'daoyuan.worldbook.core' },
      ],
    }).success).toBe(false);
    expect(resolvedResponseDataSchemaV1.safeParse({
      ...disabled,
      loadOrder: [
        ...disabled.loadOrder,
        { kind: 'package', id: packageId },
      ],
    }).success).toBe(false);
  });

  it('accepts disabled projections but rejects orphaned and enabled disabled-owner entries', () => {
    const disabled = createDisabledResolvedResponse();
    expect(resolvedResponseDataSchemaV1.safeParse(disabled).success).toBe(true);

    expect(resolvedResponseDataSchemaV1.safeParse({
      ...disabled,
      entryStates: [{
        ...disabled.entryStates[0],
        owner: { kind: 'component', id: 'daoyuan.regex.core' },
      }],
    }).success).toBe(false);
    expect(resolvedResponseDataSchemaV1.safeParse({
      ...disabled,
      entryStates: [{
        ...disabled.entryStates[1],
        owner: { kind: 'package', id: 'dlc:daoyuan.orphan' },
      }],
    }).success).toBe(false);
    expect(resolvedResponseDataSchemaV1.safeParse({
      ...disabled,
      entryStates: disabled.entryStates.map((entry) => (
        entry.owner.kind === 'component' ? { ...entry, enabled: true } : entry
      )),
    }).success).toBe(false);
    expect(resolvedResponseDataSchemaV1.safeParse({
      ...disabled,
      entryStates: disabled.entryStates.map((entry) => (
        entry.owner.kind === 'package' ? { ...entry, enabled: true } : entry
      )),
    }).success).toBe(false);
  });

  it('accepts structured failures and exposes the stable issue-code set', () => {
    const failed: ResolverResponseDataV1 = {
      status: 'failed',
      resolverVersion: ResolverVersion,
      issues: [{
        code: 'CARD_NAME_UNRECOGNIZED',
        message: 'The card name has no supported DaoYuan version',
        decisionTrail: [],
        dependencyPath: [],
        cardDataName: 'unknown card',
      }],
    };
    expect(resolverResponseDataSchemaV1.safeParse(failed).success).toBe(true);
    expect(resolverIssueCodeSchemaV1.options).toEqual([
      'CARD_NAME_UNRECOGNIZED',
      'CORE_VERSION_UNSUPPORTED',
      'REQUESTED_PACKAGE_UNAVAILABLE',
      'PINNED_RELEASE_UNAVAILABLE',
      'DEPENDENCY_TARGET_UNAVAILABLE',
      'DEPENDENCY_RANGE_UNSATISFIED',
      'NO_COMPATIBLE_RELEASE',
      'NODE_CONFLICT',
      'DEPENDENCY_CYCLE',
      'CORE_UNREACHABLE',
      'ENTRY_STATE_MISMATCH',
    ]);
  });

  it('encodes unknown requested packages and single-edge self cycles precisely', () => {
    expect(resolverIssueSchemaV1.safeParse({
      code: 'REQUESTED_PACKAGE_UNAVAILABLE',
      message: 'The requested package is unknown',
      decisionTrail: [],
      dependencyPath: [],
      packageId,
      reason: 'unknown',
    }).success).toBe(true);
    expect(resolverIssueSchemaV1.safeParse({
      code: 'PINNED_RELEASE_UNAVAILABLE',
      message: 'The pinned artifact does not match',
      decisionTrail: [],
      dependencyPath: [],
      packageId,
      version: '1.0.0',
      artifactSha256,
      reason: 'artifact_mismatch',
    }).success).toBe(true);
    expect(resolverIssueSchemaV1.safeParse({
      code: 'DEPENDENCY_CYCLE',
      message: 'The package depends on itself',
      decisionTrail: [{ packageId, version: '1.0.0' }],
      dependencyPath: [],
      declarations: [{
        declaredById: packageId,
        targetId: packageId,
        range: '^1.0.0',
      }],
    }).success).toBe(true);
    expect(resolverIssueSchemaV1.safeParse({
      code: 'ENTRY_STATE_MISMATCH',
      message: 'The entry snapshot does not match its immutable source',
      decisionTrail: [{ packageId, version: '1.0.0' }],
      dependencyPath: [],
      ownerId: packageId,
      reason: 'source_mismatch',
    }).success).toBe(true);
  });
});
