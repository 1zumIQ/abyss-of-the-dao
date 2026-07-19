import { describe, expect, it } from '@jest/globals';

import {
  WorkshopRegistryError,
  artifactDownloadResponseCodec,
  exactReleaseDetailResponseCodec,
  packageDetailResponseCodec,
  packageListQueryCodec,
  packageListResponseCodec,
  publicExactReleaseDetailSchemaV1,
  publicPackageListItemSchemaV1,
  publicReleaseHistorySchemaV1,
  publisherDetailResponseCodec,
  registryTargetSchemaV1,
  registryTargetsResponseCodec,
  releaseHistoryResponseCodec,
  sameOriginWorkshopApiUrlSchemaV1,
  workshopRegistryErrorCodeSchema,
  type PublicExactReleaseDetailV1,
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
  readme: '# Snow\n',
  dependencies: { 'daoyuan.core': '^5.2.0' },
  conflicts: {},
  entries: [{
    entryId,
    kind: 'worldbook',
    ordinal: 0,
    defaultEnabled: true,
  }],
  assets: [{
    assetId,
    label: 'Snow portrait',
    path: 'assets/snow.webp',
    blobId: `sha256:${assetSha256}`,
    sha256: assetSha256,
    mimeType: 'image/webp',
    width: 512,
    height: 768,
    byteLength: 1_024,
    url: 'https://assets.example/packages/snow.webp',
  }],
  artifact: {
    sha256: 'c'.repeat(64),
    byteLength: 4_096,
    contentType: 'application/octet-stream',
    downloadUrl: '/workshop/api/registry/artifacts/snow-1.2.0',
  },
  signingKeyId: 'workshop-production-2026-01',
  publishedAt: latestRelease.publishedAt,
};

describe('Workshop registry V1 public contracts', () => {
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
      entries: [{
        ...exactRelease.entries[0],
        archivePath: `worldbooks/${entryId}.json`,
        contentHash: 'd'.repeat(64),
        byteLength: 512,
      }],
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
    expect(publicExactReleaseDetailSchemaV1.safeParse({
      ...exactRelease,
      conflicts: { 'daoyuan.core': '*' },
    }).success).toBe(false);
  });

  it('accepts only canonical same-origin Workshop artifact endpoints', () => {
    expect(sameOriginWorkshopApiUrlSchemaV1.safeParse(
      '/workshop/api/registry/artifacts/snow-1.2.0?download=1',
    ).success).toBe(true);
    expect(sameOriginWorkshopApiUrlSchemaV1.safeParse(
      'https://workshop.invalid/workshop/api/registry/artifacts/snow-1.2.0',
    ).success).toBe(false);
    expect(sameOriginWorkshopApiUrlSchemaV1.safeParse(
      '/workshop/api/registry/../private/artifact',
    ).success).toBe(false);
    expect(sameOriginWorkshopApiUrlSchemaV1.safeParse(
      '/workshop/api/registry/artifact#fragment',
    ).success).toBe(false);
  });

  it('models selectable components and published packages as a discriminated union', () => {
    expect(registryTargetSchemaV1.safeParse({
      kind: 'component',
      targetId: 'daoyuan.core',
      displayName: 'DaoYuan Core',
      availableVersions: ['5.2.0', '5.1.0'],
    }).success).toBe(true);
    expect(registryTargetSchemaV1.safeParse({
      kind: 'package',
      targetId: packageId,
      type: 'mod',
      latestRelease,
      publisher,
      availableVersions: ['1.2.0', '1.1.0'],
    }).success).toBe(true);
    expect(registryTargetSchemaV1.parse({
      kind: 'package',
      targetId: packageId,
      type: 'mod',
      latestRelease,
      publisher,
      availableVersions: ['1.2.0'],
      packageRecordId: '01890d57-02d8-7cc1-98a1-123456789abc',
    })).toEqual({
      kind: 'package',
      targetId: packageId,
      type: 'mod',
      latestRelease,
      publisher,
      availableVersions: ['1.2.0'],
    });
  });

  it('roundtrips every V1 envelope codec and rejects future versions', () => {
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
        encoded: packageListResponseCodec.encode({ items: [modListItem], nextCursor: null }),
        decode: (value: unknown) => packageListResponseCodec.safeDecode(value),
      },
      {
        name: 'package detail response',
        encoded: packageDetailResponseCodec.encode({
          packageId,
          type: 'mod',
          publisher,
          latestRelease: exactRelease,
        }),
        decode: (value: unknown) => packageDetailResponseCodec.safeDecode(value),
      },
      {
        name: 'release history response',
        encoded: releaseHistoryResponseCodec.encode({
          packageId,
          type: 'mod',
          releases: [latestRelease],
        }),
        decode: (value: unknown) => releaseHistoryResponseCodec.safeDecode(value),
      },
      {
        name: 'exact release response',
        encoded: exactReleaseDetailResponseCodec.encode(exactRelease),
        decode: (value: unknown) => exactReleaseDetailResponseCodec.safeDecode(value),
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
          }],
        }),
        decode: (value: unknown) => registryTargetsResponseCodec.safeDecode(value),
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
        schemaVersion: 2,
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
