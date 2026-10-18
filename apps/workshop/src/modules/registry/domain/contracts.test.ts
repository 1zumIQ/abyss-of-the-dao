import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_DISPLAY_LABEL_MAX_LENGTH,
  WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH,
  WORKSHOP_PACKAGE_TITLE_MAX_LENGTH,
} from '@/modules/content/domain';

import {
  MAX_REGISTRY_TARGET_CORE_PATH_STEPS,
  MAX_REGISTRY_TARGETS_PAGE_SIZE,
  WorkshopRegistryError,
  artifactDownloadResponseCodec,
  exactReleaseDetailResponseCodec,
  packageDetailResponseCodec,
  packageListQueryCodec,
  packageListResponseCodec,
  publicExactReleaseDetailSchemaV1,
  publicExactReleaseDetailSchemaV2,
  publicPackageListItemSchemaV1,
  publicReleaseAssetSchemaV1,
  publicReleaseHistorySchemaV1,
  publicReleaseHistorySchemaV2,
  publicReleaseRelationsProjectionSchemaV1,
  publicReleaseRelationsProjectionSchemaV2,
  publisherDetailResponseCodec,
  publisherPackageListQueryCodec,
  registryTargetSchemaV1,
  registryTargetsQueryCodec,
  registryTargetsResponseCodec,
  registryArtifactDownloadApiPath,
  registryReleaseReadmeRawApiPath,
  releaseAssetsResponseCodec,
  releaseEntriesResponseCodec,
  releaseHistoryResponseCodec,
  releaseReadmeResponseCodec,
  releaseRelationsResponseCodec,
  sameOriginWorkshopApiUrlSchemaV1,
  workshopRegistryErrorCodeSchema,
  type PublicExactReleaseDetailV1,
  type PublicExactReleaseDetailV2,
  type PublicPackageListItemV1,
  type PublicPublisherSummaryV1,
} from './index';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const dlcPackageId = 'dlc:daoyuan.winter';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789abc';
const assetSha256 = 'b'.repeat(64);

const publisher: PublicPublisherSummaryV1 = {
  publisherId,
  currentDisplayName: 'Snow Author',
  currentAvatarUrl: null,
};

const latestRelease = {
  version: '1.2.0',
  displayName: 'Snow',
  summary: 'A quiet snow package',
  publishedAt: '2026-07-19T02:00:00.000Z',
} as const;

const packageCorePath = [{
  declaredById: packageId,
  targetId: 'daoyuan.core',
  range: '^5.2.0',
}] as const;

const modListItem: PublicPackageListItemV1 = {
  packageId,
  type: 'mod',
  latestRelease,
  publisher,
};

const dlcListItem: PublicPackageListItemV1 = {
  packageId: dlcPackageId,
  type: 'dlc',
  latestRelease: {
    version: '2.0.0',
    displayName: 'Winter',
    summary: 'Official winter content',
    publishedAt: '2026-07-18T02:00:00.000Z',
  },
  publisher: null,
};

const exactRelease: PublicExactReleaseDetailV1 = {
  packageId,
  type: 'mod',
  version: latestRelease.version,
  displayName: latestRelease.displayName,
  summary: latestRelease.summary,
  contentCounts: { worldbook: 1, character: 0, regex: 0, assets: 1 },
  relationCounts: { dependencies: 1, conflicts: 0 },
  hasReadme: true,
  artifact: {
    sha256: 'c'.repeat(64),
    byteLength: 4_096,
    contentType: 'application/octet-stream',
    downloadUrl: registryArtifactDownloadApiPath(packageId, latestRelease.version),
  },
  signingKeyId: 'workshop-production-2026-01',
  publishedAt: latestRelease.publishedAt,
};

const exactReleaseV2: PublicExactReleaseDetailV2 = {
  packageId: exactRelease.packageId,
  type: exactRelease.type,
  version: exactRelease.version,
  availability: 'available',
  displayName: exactRelease.displayName,
  summary: exactRelease.summary,
  contentCounts: exactRelease.contentCounts,
  relationCounts: exactRelease.relationCounts,
  hasReadme: exactRelease.hasReadme,
  artifact: exactRelease.artifact,
  publishedAt: exactRelease.publishedAt,
};

const releaseEntry = {
  entryId,
  kind: 'worldbook' as const,
  ordinal: 0,
  defaultEnabled: true,
};

const releaseAsset = {
  assetId,
  label: 'Snow portrait',
  path: 'assets/snow.webp',
  blobId: `sha256:${assetSha256}`,
  sha256: assetSha256,
  mimeType: 'image/webp' as const,
  width: 512,
  height: 768,
  byteLength: 1_024,
  url: 'https://assets.example/packages/snow.webp',
};

describe('Workshop registry public contracts', () => {
  it('shares immutable release display bounds with authoring and artifacts', () => {
    expect(publicExactReleaseDetailSchemaV1.safeParse({
      ...exactRelease,
      displayName: 't'.repeat(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH),
      summary: 's'.repeat(WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH),
    }).success).toBe(true);
    expect(publicExactReleaseDetailSchemaV1.safeParse({
      ...exactRelease,
      displayName: 't'.repeat(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH + 1),
    }).success).toBe(false);
    expect(publicExactReleaseDetailSchemaV1.safeParse({
      ...exactRelease,
      summary: 's'.repeat(WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH + 1),
    }).success).toBe(false);
    expect(publicReleaseAssetSchemaV1.safeParse({
      ...releaseAsset,
      label: 'a'.repeat(WORKSHOP_DISPLAY_LABEL_MAX_LENGTH),
    }).success).toBe(true);
    expect(publicReleaseAssetSchemaV1.safeParse({
      ...releaseAsset,
      label: 'a'.repeat(WORKSHOP_DISPLAY_LABEL_MAX_LENGTH + 1),
    }).success).toBe(false);
  });

  it('normalizes package-list queries and applies explicit V1 defaults', () => {
    const decoded = packageListQueryCodec.decode({
      schemaVersion: 1,
      data: { query: '  cafe\u0301 \t snow  ' },
    });

    expect(decoded).toEqual({
      schemaVersion: 1,
      data: {
        query: 'café snow',
        type: 'all',
        cursor: null,
        limit: 30,
      },
    });
    expect(packageListQueryCodec.decode({
      schemaVersion: 1,
      data: { unexpected: true },
    })).toEqual({
      schemaVersion: 1,
      data: {
        query: null,
        type: 'all',
        cursor: null,
        limit: 30,
      },
    });
  });

  it('enforces public package type and publisher identity without internal IDs', () => {
    expect(publicPackageListItemSchemaV1.parse(modListItem)).toEqual(modListItem);
    expect(publicPackageListItemSchemaV1.parse(dlcListItem)).toEqual(dlcListItem);

    expect(publicPackageListItemSchemaV1.safeParse({
      ...modListItem,
      publisher: { ...publisher, publisherId: `pub_v1_${'d'.repeat(32)}` },
    }).success).toBe(false);
    expect(publicPackageListItemSchemaV1.parse({
      ...modListItem,
      profileId: '01890d57-02d8-7cc1-98a1-123456789abc',
    })).toEqual(modListItem);
    expect(publicPackageListItemSchemaV1.parse({
      ...modListItem,
      publisher: { ...publisher, lastKnownAvatarHash: 'private-avatar-hash' },
    })).toEqual(modListItem);
  });

  it('keeps exact releases as leak-minimized public projections', () => {
    expect(publicExactReleaseDetailSchemaV1.parse(exactRelease)).toEqual(exactRelease);

    expect(publicExactReleaseDetailSchemaV1.parse({
      ...exactRelease,
      releaseId: '01890d57-02d8-7cc1-98a1-123456789abc',
    })).toEqual(exactRelease);
    expect(publicExactReleaseDetailSchemaV1.parse({
      ...exactRelease,
      readme: '# private full content\n',
      dependencies: { 'daoyuan.core': '^5.2.0' },
      conflicts: {},
      entries: [releaseEntry],
      assets: [releaseAsset],
    })).toEqual(exactRelease);
    expect(publicExactReleaseDetailSchemaV1.parse({
      ...exactRelease,
      artifact: {
        ...exactRelease.artifact,
        pathname: 'packages/private-record/releases/1.2.0/artifact.dymod',
      },
    })).toEqual(exactRelease);
    expect(publicExactReleaseDetailSchemaV1.parse({
      ...exactRelease,
      sourceBindings: [],
    })).toEqual(exactRelease);
  });

  it('requires canonical release ordering and distinct relation roles', () => {
    expect(publicReleaseHistorySchemaV1.safeParse({
      packageId,
      type: 'mod',
      releases: [
        latestRelease,
        { ...latestRelease, version: '1.1.0', publishedAt: '2026-07-18T01:00:00Z' },
      ],
    }).success).toBe(true);
    expect(publicReleaseHistorySchemaV1.safeParse({
      packageId,
      type: 'mod',
      releases: [
        { ...latestRelease, version: '1.1.0' },
        latestRelease,
      ],
    }).success).toBe(false);
    expect(publicReleaseRelationsProjectionSchemaV1.safeParse({
      packageId,
      version: exactRelease.version,
      dependencies: [{ targetId: 'daoyuan.core', range: '^5.2.0' }],
      conflicts: [{ targetId: 'daoyuan.core', range: '*' }],
      truncated: false,
      completeArtifactUrl: exactRelease.artifact.downloadUrl,
    }).success).toBe(false);
  });

  it('preserves microsecond precision in public catalog ordering', () => {
    const newer = {
      ...modListItem,
      latestRelease: {
        ...modListItem.latestRelease,
        publishedAt: '2026-07-19T02:00:00.000456Z',
      },
    };
    const older = {
      ...dlcListItem,
      latestRelease: {
        ...dlcListItem.latestRelease,
        publishedAt: '2026-07-19T02:00:00.000123Z',
      },
    };

    expect(packageListResponseCodec.safeDecode({
      schemaVersion: 1,
      data: { items: [newer, older], nextCursor: null },
    }).success).toBe(true);
    expect(packageListResponseCodec.safeDecode({
      schemaVersion: 1,
      data: { items: [older, newer], nextCursor: null },
    }).success).toBe(false);
  });

  it('accepts only canonical same-origin Workshop artifact endpoints', () => {
    expect(sameOriginWorkshopApiUrlSchemaV1.safeParse(
      registryArtifactDownloadApiPath(packageId, latestRelease.version),
    ).success).toBe(true);
    expect(sameOriginWorkshopApiUrlSchemaV1.safeParse(
      `https://workshop.invalid${registryArtifactDownloadApiPath(
        packageId,
        latestRelease.version,
      )}`,
    ).success).toBe(false);
    expect(sameOriginWorkshopApiUrlSchemaV1.safeParse(
      '/workshop/api/registry/../private/artifact',
    ).success).toBe(false);
    expect(sameOriginWorkshopApiUrlSchemaV1.safeParse(
      '/workshop/api/registry/artifact#fragment',
    ).success).toBe(false);
    expect(sameOriginWorkshopApiUrlSchemaV1.safeParse(
      `${registryArtifactDownloadApiPath(packageId, latestRelease.version)}?download=1`,
    ).success).toBe(false);
  });

  it('models selectable components and published packages as a discriminated union', () => {
    expect(registryTargetSchemaV1.safeParse({
      kind: 'component',
      targetId: 'daoyuan.core',
      displayName: 'DaoYuan Core',
      availableVersions: ['5.2.0', '5.1.0'],
      availableVersionsTruncated: false,
      knownCoreDependencyPath: [],
    }).success).toBe(true);
    expect(registryTargetSchemaV1.safeParse({
      kind: 'package',
      targetId: packageId,
      type: 'mod',
      latestRelease,
      publisher,
      availableVersions: ['1.2.0', '1.1.0'],
      availableVersionsTruncated: false,
      knownCoreDependencyPath: packageCorePath,
    }).success).toBe(true);
    expect(registryTargetSchemaV1.parse({
      kind: 'package',
      targetId: packageId,
      type: 'mod',
      latestRelease,
      publisher,
      availableVersions: ['1.2.0'],
      availableVersionsTruncated: false,
      knownCoreDependencyPath: packageCorePath,
      packageRecordId: '01890d57-02d8-7cc1-98a1-123456789abc',
    })).toEqual({
      kind: 'package',
      targetId: packageId,
      type: 'mod',
      latestRelease,
      publisher,
      availableVersions: ['1.2.0'],
      availableVersionsTruncated: false,
      knownCoreDependencyPath: packageCorePath,
    });

    expect(registryTargetSchemaV1.safeParse({
      kind: 'package',
      targetId: packageId,
      type: 'mod',
      latestRelease,
      publisher,
      availableVersions: ['1.2.0'],
      availableVersionsTruncated: false,
      knownCoreDependencyPath: [],
    }).success).toBe(false);
    expect(registryTargetSchemaV1.safeParse({
      kind: 'package',
      targetId: packageId,
      type: 'mod',
      latestRelease,
      publisher,
      availableVersions: ['1.1.0'],
      availableVersionsTruncated: false,
      knownCoreDependencyPath: packageCorePath,
    }).success).toBe(false);
    expect(registryTargetSchemaV1.safeParse({
      kind: 'package',
      targetId: packageId,
      type: 'mod',
      latestRelease,
      publisher,
      availableVersions: ['1.2.0'],
      availableVersionsTruncated: false,
      knownCoreDependencyPath: [{
        declaredById: packageId,
        targetId: 'dlc:daoyuan.bridge',
        range: '^1.0.0',
      }, {
        declaredById: 'dlc:daoyuan.bridge',
        targetId: packageId,
        range: '^1.0.0',
      }, {
        declaredById: packageId,
        targetId: 'daoyuan.core',
        range: '^5.2.0',
      }],
    }).success).toBe(false);
  });

  it('enforces bounded target and version pages with explicit truncation', () => {
    const fullVersionPage = Array.from(
      { length: 32 },
      (_, index) => `1.${31 - index}.0`,
    );
    expect(registryTargetSchemaV1.safeParse({
      kind: 'package',
      targetId: packageId,
      type: 'mod',
      latestRelease: { ...latestRelease, version: fullVersionPage[0] },
      publisher,
      availableVersions: fullVersionPage,
      availableVersionsTruncated: true,
      knownCoreDependencyPath: packageCorePath,
    }).success).toBe(true);
    expect(registryTargetSchemaV1.safeParse({
      kind: 'package',
      targetId: packageId,
      type: 'mod',
      latestRelease,
      publisher,
      availableVersions: ['1.2.0'],
      availableVersionsTruncated: true,
      knownCoreDependencyPath: packageCorePath,
    }).success).toBe(false);

    const oversizedCorePath = Array.from(
      { length: MAX_REGISTRY_TARGET_CORE_PATH_STEPS + 1 },
      (_, index) => ({
        declaredById: index === 0
          ? packageId
          : `dlc:daoyuan.path_${(index - 1).toString().padStart(2, '0')}`,
        targetId: index === MAX_REGISTRY_TARGET_CORE_PATH_STEPS
          ? 'daoyuan.core'
          : `dlc:daoyuan.path_${index.toString().padStart(2, '0')}`,
        range: '*',
      }),
    );
    expect(registryTargetSchemaV1.safeParse({
      kind: 'package',
      targetId: packageId,
      type: 'mod',
      latestRelease,
      publisher,
      availableVersions: ['1.2.0'],
      availableVersionsTruncated: false,
      knownCoreDependencyPath: oversizedCorePath,
    }).success).toBe(false);

    const targets = Array.from(
      { length: MAX_REGISTRY_TARGETS_PAGE_SIZE + 1 },
      (_, index) => ({
        kind: 'component' as const,
        targetId: `daoyuan.component_${index.toString().padStart(2, '0')}`,
        displayName: `Component ${index}`,
        availableVersions: ['5.2.0'],
        availableVersionsTruncated: false,
        knownCoreDependencyPath: [{
          declaredById: `daoyuan.component_${index.toString().padStart(2, '0')}`,
          targetId: 'daoyuan.core',
          range: '^5.2.0',
        }],
      }),
    );
    expect(registryTargetsResponseCodec.safeDecode({
      schemaVersion: 1,
      data: { targets, nextCursor: null },
    }).success).toBe(false);
  });

  it('strips current target additions and rejects future target envelopes', () => {
    const query = registryTargetsQueryCodec.encode({
      query: 'core',
      cursor: null,
      limit: 20,
    });
    expect(registryTargetsQueryCodec.safeDecode({
      ...query,
      internal: true,
      data: { ...query.data, databaseLimit: 10_000 },
    })).toEqual({ success: true, data: query });
    expect(registryTargetsQueryCodec.safeDecode({
      ...query,
      schemaVersion: 2,
    }).success).toBe(false);

    const response = registryTargetsResponseCodec.encode({
      targets: [{
        kind: 'component',
        targetId: 'daoyuan.core',
        displayName: 'DaoYuan Core',
        availableVersions: ['5.2.0'],
        availableVersionsTruncated: false,
        knownCoreDependencyPath: [],
      }],
      nextCursor: null,
    });
    expect(registryTargetsResponseCodec.safeDecode({
      ...response,
      internal: true,
      data: { ...response.data, totalReleaseRows: 10_000 },
    })).toEqual({ success: true, data: response });
    expect(registryTargetsResponseCodec.safeDecode({
      ...response,
      schemaVersion: 2,
    }).success).toBe(false);
  });

  it('migrates historical release projections before emitting only V2', () => {
    expect(exactReleaseDetailResponseCodec.decode({
      schemaVersion: 1,
      data: exactRelease,
    })).toEqual({ schemaVersion: 2, data: exactReleaseV2 });
    expect(packageDetailResponseCodec.decode({
      schemaVersion: 1,
      data: {
        packageId,
        type: 'mod',
        publisher,
        latestRelease: exactRelease,
      },
    })).toEqual({
      schemaVersion: 2,
      data: {
        packageId,
        type: 'mod',
        publisher,
        latestRelease: exactReleaseV2,
      },
    });
    expect(releaseHistoryResponseCodec.decode({
      schemaVersion: 1,
      data: { packageId, type: 'mod', releases: [latestRelease] },
    })).toEqual({
      schemaVersion: 2,
      data: {
        packageId,
        type: 'mod',
        releases: [{ ...latestRelease, availability: 'available' }],
      },
    });
    expect(releaseRelationsResponseCodec.decode({
      schemaVersion: 1,
      data: {
        packageId,
        version: exactRelease.version,
        dependencies: [{ targetId: 'daoyuan.core', range: '^5.2.0' }],
        conflicts: [],
        truncated: false,
        completeArtifactUrl: exactRelease.artifact.downloadUrl,
      },
    })).toEqual({
      schemaVersion: 2,
      data: {
        packageId,
        version: exactRelease.version,
        availability: 'available',
        dependencies: [{ targetId: 'daoyuan.core', range: '^5.2.0' }],
        conflicts: [],
        truncated: false,
        completeArtifactUrl: exactRelease.artifact.downloadUrl,
      },
    });

    expect(exactReleaseDetailResponseCodec.encode(exactReleaseV2))
      .not.toHaveProperty('data.signingKeyId');
    expect(exactReleaseDetailResponseCodec.safeDecode({
      schemaVersion: 3,
      data: exactReleaseV2,
    }).success).toBe(false);
  });

  it('makes yanked detail and relation projections structurally read-only', () => {
    const yanked = {
      ...exactReleaseV2,
      availability: 'yanked' as const,
      artifact: { ...exactReleaseV2.artifact, downloadUrl: null },
    };
    expect(publicExactReleaseDetailSchemaV2.parse(yanked)).toEqual(yanked);
    expect(publicExactReleaseDetailSchemaV2.safeParse({
      ...yanked,
      artifact: exactReleaseV2.artifact,
    }).success).toBe(false);
    expect(publicReleaseHistorySchemaV2.safeParse({
      packageId,
      type: 'mod',
      releases: [{ ...latestRelease, availability: 'yanked' }],
    }).success).toBe(true);
    expect(publicReleaseRelationsProjectionSchemaV2.safeParse({
      packageId,
      version: exactRelease.version,
      availability: 'yanked',
      dependencies: [{ targetId: 'daoyuan.core', range: '^5.2.0' }],
      conflicts: [],
      truncated: false,
      completeArtifactUrl: null,
    }).success).toBe(true);
  });

  it('roundtrips every current envelope codec and rejects future versions', () => {
    const cases = [
      {
        name: 'package list query',
        encoded: packageListQueryCodec.encode({
          query: null,
          type: 'all',
          cursor: null,
          limit: 30,
        }),
        decode: (value: unknown) => packageListQueryCodec.safeDecode(value),
      },
      {
        name: 'package list response',
        encoded: packageListResponseCodec.encode({
          items: [{ ...modListItem, thumbnail: null }],
          nextCursor: null,
        }),
        decode: (value: unknown) => packageListResponseCodec.safeDecode(value),
      },
      {
        name: 'publisher package list query',
        encoded: publisherPackageListQueryCodec.encode({
          query: null,
          cursor: null,
          limit: 30,
        }),
        decode: (value: unknown) => publisherPackageListQueryCodec.safeDecode(value),
      },
      {
        name: 'package detail response',
        encoded: packageDetailResponseCodec.encode({
          packageId,
          type: 'mod',
          publisher,
          latestRelease: exactReleaseV2,
        }),
        decode: (value: unknown) => packageDetailResponseCodec.safeDecode(value),
      },
      {
        name: 'release history response',
        encoded: releaseHistoryResponseCodec.encode({
          packageId,
          type: 'mod',
          releases: [{ ...latestRelease, availability: 'available' }],
        }),
        decode: (value: unknown) => releaseHistoryResponseCodec.safeDecode(value),
      },
      {
        name: 'exact release response',
        encoded: exactReleaseDetailResponseCodec.encode(exactReleaseV2),
        decode: (value: unknown) => exactReleaseDetailResponseCodec.safeDecode(value),
      },
      {
        name: 'release README response',
        encoded: releaseReadmeResponseCodec.encode({
          packageId,
          version: exactRelease.version,
          preview: '# Snow\n',
          previewTruncated: false,
          rawUrl: registryReleaseReadmeRawApiPath(packageId, exactRelease.version),
          allowedImageUrls: [releaseAsset.url],
        }),
        decode: (value: unknown) => releaseReadmeResponseCodec.safeDecode(value),
      },
      {
        name: 'release entries response',
        encoded: releaseEntriesResponseCodec.encode({
          packageId,
          version: exactRelease.version,
          entries: [releaseEntry],
        }),
        decode: (value: unknown) => releaseEntriesResponseCodec.safeDecode(value),
      },
      {
        name: 'release assets response',
        encoded: releaseAssetsResponseCodec.encode({
          packageId,
          version: exactRelease.version,
          assets: [releaseAsset],
        }),
        decode: (value: unknown) => releaseAssetsResponseCodec.safeDecode(value),
      },
      {
        name: 'release relations response',
        encoded: releaseRelationsResponseCodec.encode({
          packageId,
          version: exactRelease.version,
          availability: 'available',
          dependencies: [{ targetId: 'daoyuan.core', range: '^5.2.0' }],
          conflicts: [],
          truncated: false,
          completeArtifactUrl: exactRelease.artifact.downloadUrl,
        }),
        decode: (value: unknown) => releaseRelationsResponseCodec.safeDecode(value),
      },
      {
        name: 'publisher detail response',
        encoded: publisherDetailResponseCodec.encode(publisher),
        decode: (value: unknown) => publisherDetailResponseCodec.safeDecode(value),
      },
      {
        name: 'registry targets response',
        encoded: registryTargetsResponseCodec.encode({
          targets: [{
            kind: 'component',
            targetId: 'daoyuan.core',
            displayName: 'DaoYuan Core',
            availableVersions: ['5.2.0'],
            availableVersionsTruncated: false,
            knownCoreDependencyPath: [],
          }],
          nextCursor: null,
        }),
        decode: (value: unknown) => registryTargetsResponseCodec.safeDecode(value),
      },
      {
        name: 'registry targets query',
        encoded: registryTargetsQueryCodec.encode({
          query: 'snow',
          cursor: null,
          limit: 20,
        }),
        decode: (value: unknown) => registryTargetsQueryCodec.safeDecode(value),
      },
      {
        name: 'artifact metadata response',
        encoded: artifactDownloadResponseCodec.encode({
          packageId,
          version: exactRelease.version,
          artifact: exactRelease.artifact,
          signingKeyId: exactRelease.signingKeyId,
        }),
        decode: (value: unknown) => artifactDownloadResponseCodec.safeDecode(value),
      },
    ];

    for (const contract of cases) {
      expect(contract.decode(contract.encoded)).toEqual({
        success: true,
        data: contract.encoded,
      });
      expect(contract.decode({
        ...contract.encoded,
        schemaVersion: contract.encoded.schemaVersion + 1,
      }).success).toBe(false);
      expect(contract.decode({
        ...contract.encoded,
        unknownEnvelopeField: contract.name,
      })).toEqual({
        success: true,
        data: contract.encoded,
      });
      expect(contract.decode({
        ...contract.encoded,
        data: {
          ...contract.encoded.data,
          unknownDataField: contract.name,
        },
      })).toEqual({
        success: true,
        data: contract.encoded,
      });
    }
  });

  it('keeps registry error codes strict and transport-independent', () => {
    const error = new WorkshopRegistryError('PACKAGE_NOT_FOUND', 'Package not found');

    expect(error).toMatchObject({
      name: 'WorkshopRegistryError',
      code: 'PACKAGE_NOT_FOUND',
      message: 'Package not found',
    });
    expect(workshopRegistryErrorCodeSchema.safeParse('INVALID_HTTP_METHOD').success)
      .toBe(false);
  });
});
