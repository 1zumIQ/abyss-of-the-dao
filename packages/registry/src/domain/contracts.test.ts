import { registryArtifactDownloadApiPath } from '@daoyuan/domain/registry/artifact-download';
import { DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE } from '@daoyuan/domain/dymod/media-types';
import {
  WORKSHOP_PUBLIC_BLOB_URL_MAX_BYTES,
} from '@daoyuan/domain/assets';
import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
} from '@daoyuan/domain/normalized-image';

import { describe, expect, it } from 'vitest';

import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  WORKSHOP_DISPLAY_LABEL_MAX_LENGTH,
  WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH,
  WORKSHOP_PACKAGE_TITLE_MAX_LENGTH,
} from '@daoyuan/domain/mod-content/primitives';
import { dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

import {
  MAX_REGISTRY_TARGET_CORE_PATH_STEPS,
  MAX_REGISTRY_TARGETS_PAGE_SIZE,
  exactReleaseDetailResponseCodec,
  packageDetailResponseCodec,
  packageListQueryCodec,
  packageListResponseDataSchemaV1,
  publicExactReleaseDetailSchema,
  publicPackageListItemSchemaV1,
  publicReleaseAssetSchemaV1,
  publicReleaseAssetsProjectionSchemaV1,
  publicReleaseHistorySchemaV1,
  publicReleaseRelationsProjectionSchema,
  publisherPackageListQueryCodec,
  registryTargetSchema,
  registryTargetsQueryCodec,
  registryTargetsResponseEnvelopeSchema,
  releaseEntriesResponseCodec,
  releaseHistoryResponseCodec,
  releaseRelationsResponseCodec,
  type PublicExactReleaseDetail,
  type PublicPackageListItemV1,
  type PublicPublisherSummaryV1,
} from './contracts';
import {
  WorkshopRegistryError,
  workshopRegistryErrorCodeSchema,
} from './errors';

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
  tags: ['story'] as ['story'],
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
  thumbnail: null,
};

const dlcListItem: PublicPackageListItemV1 = {
  packageId: dlcPackageId,
  type: 'dlc',
  latestRelease: {
    version: '2.0.0',
    displayName: 'Winter',
    summary: 'Official winter content',
    tags: ['visual'],
    publishedAt: '2026-07-18T02:00:00.000Z',
  },
  publisher: null,
  thumbnail: null,
};

const exactReleaseDetail: PublicExactReleaseDetail = {
  contentVersion: dymodTestContentVersion,
  packageId,
  type: 'mod',
  version: latestRelease.version,
  availability: 'available',
  displayName: latestRelease.displayName,
  summary: latestRelease.summary,
  tags: latestRelease.tags,
  thumbnail: null,
  contentCounts: {
    openingPresets: 0, worldbook: 1, character: 0, regex: 0, script: 0, assets: 1,
  },
  relationCounts: { dependencies: 1, conflicts: 0 },
  ineligibleComponentIds: [],
  hasReadme: true,
  artifact: {
    sha256: 'c'.repeat(64),
    byteLength: 4_096,
    contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
    downloadUrl: registryArtifactDownloadApiPath(packageId, latestRelease.version),
  },
  publishedAt: latestRelease.publishedAt,
};

const releaseEntry = {
  entryId,
  kind: 'worldbook' as const,
  operation: 'add' as const,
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

function contractCase<Data>(
  name: string,
  codec: {
    encode: (data: Data) => { schemaVersion: number; data: object };
    safeDecode: (input: unknown) => { success: boolean };
  },
  data: NoInfer<Data>,
) {
  return { name, data, encoded: codec.encode(data), decode: (input: unknown) => codec.safeDecode(input) };
}

describe('Workshop registry public contracts', () => {
  it('accepts current detail and entry responses and rejects retired versions', () => {
    const exactReleaseResponse = { schemaVersion: 4, data: exactReleaseDetail };
    expect(exactReleaseDetailResponseCodec.currentSchema.safeParse(exactReleaseResponse).success).toBe(true);

    const packageResponse = { schemaVersion: 4, data: {
      packageId, type: 'mod' as const, publisher, latestRelease: exactReleaseDetail,
    } };
    expect(packageDetailResponseCodec.currentSchema.safeParse(packageResponse).success).toBe(true);
    expect(packageDetailResponseCodec.currentSchema.safeParse({
      ...packageResponse,
      data: { ...packageResponse.data, latestRelease: { ...exactReleaseDetail, packageId: dlcPackageId } },
    }).success).toBe(false);

    const entriesResponse = { schemaVersion: 4, data: {
      packageId,
      version: '1.2.0',
      contentVersion: dymodTestContentVersion,
      entries: [releaseEntry],
    } };
    expect(releaseEntriesResponseCodec.currentSchema.safeParse(entriesResponse).success).toBe(true);
    expect(releaseEntriesResponseCodec.currentSchema.safeParse({
      ...entriesResponse,
      data: { ...entriesResponse.data, entries: [] },
    }).success).toBe(true);

    for (const schemaVersion of [1, 2, 3]) {
      expect(exactReleaseDetailResponseCodec.safeDecode({ ...exactReleaseResponse, schemaVersion }).success).toBe(false);
      expect(packageDetailResponseCodec.safeDecode({ ...packageResponse, schemaVersion }).success).toBe(false);
      expect(releaseEntriesResponseCodec.safeDecode({ ...entriesResponse, schemaVersion }).success).toBe(false);
    }
  });

  it('reads shipped single-version Registry request and response bytes', () => {
    expect(decodeFrozenBytes(
      releaseHistoryResponseCodec,
      '{"schemaVersion":1,"data":{"packageId":"dlc:daoyuan.winter","type":"dlc","releases":[{"version":"2.0.0","displayName":"Winter","summary":"Official winter content","tags":["visual"],"publishedAt":"2026-07-18T02:00:00.000Z","availability":"available"}]}}',
    ).data.releases).toEqual([
      { ...dlcListItem.latestRelease, availability: 'available' },
    ]);

    expect(decodeFrozenBytes(
      packageListQueryCodec,
      '{"schemaVersion":1,"data":{"query":"café snow","type":"dlc","tag":"story","cursor":null,"limit":30}}',
    ).data).toEqual({
      query: 'café snow',
      type: 'dlc',
      tag: 'story',
      cursor: null,
      limit: 30,
    });

    expect(decodeFrozenBytes(
      publisherPackageListQueryCodec,
      '{"schemaVersion":1,"data":{"query":null,"cursor":null,"limit":30}}',
    ).data).toEqual({ query: null, cursor: null, limit: 30 });

    expect(decodeFrozenBytes(
      registryTargetsQueryCodec,
      '{"schemaVersion":1,"data":{"query":"core","cursor":null,"limit":20}}',
    ).data).toEqual({ query: 'core', cursor: null, limit: 20 });

    // Relations v1 is current-only: a page still holding it refreshes.
    expect(releaseRelationsResponseCodec.safeDecode(JSON.parse(
      '{"schemaVersion":1,"data":{"packageId":"dlc:daoyuan.winter","version":"2.0.0","availability":"available","dependencies":[{"targetId":"daoyuan.core","range":"^5.2.0"}],"conflicts":[],"truncated":false,"completeArtifactUrl":"/workshop/api/registry/packages/dlc%3Adaoyuan.winter/releases/2.0.0/artifact"}}',
    )).success).toBe(false);
  });

  it('accepts script-only and preset-only releases while rejecting empty or negative counts', () => {
    for (const kind of ['script', 'openingPresets'] as const) {
      const release = {
        ...exactReleaseDetail,
        contentCounts: { worldbook: 0, character: 0, regex: 0, script: 0, assets: 0, openingPresets: 0, [kind]: 2 },
      };
      expect(exactReleaseDetailResponseCodec.currentSchema.safeParse({
        schemaVersion: 4, data: release,
      }).success).toBe(true);
      expect(packageDetailResponseCodec.currentSchema.safeParse({
        schemaVersion: 4,
        data: { packageId, type: 'mod', publisher, latestRelease: release },
      }).success).toBe(true);
      for (const count of [0, -1]) {
        expect(exactReleaseDetailResponseCodec.currentSchema.safeParse({
          schemaVersion: 4,
          data: { ...release, contentCounts: { ...release.contentCounts, [kind]: count } },
        }).success).toBe(false);
      }
    }
  });

  it('keeps script entries after Regex entries in the current inventory', () => {
    const regexEntry = {
      entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789abd',
      kind: 'regex' as const,
      operation: 'add' as const,
      ordinal: 0,
      defaultEnabled: false,
    };
    const scriptEntries = [0, 1].map((ordinal) => ({
      entryId: `entry_01890d57-02d8-7cc1-98a1-12345678900${ordinal}`,
      kind: 'script' as const,
      operation: 'add' as const,
      ordinal,
      defaultEnabled: ordinal === 0,
    }));
    const data = {
      packageId,
      version: '1.2.0',
      contentVersion: dymodTestContentVersion,
      entries: [releaseEntry, regexEntry, ...scriptEntries],
    };
    expect(releaseEntriesResponseCodec.currentSchema.safeParse({ schemaVersion: 4, data }).success).toBe(true);
    for (const entries of [
      [releaseEntry, scriptEntries[0], regexEntry],
      [scriptEntries[0], releaseEntry],
      [releaseEntry, scriptEntries[1]],
      [releaseEntry, scriptEntries[0], scriptEntries[0]],
    ]) {
      expect(releaseEntriesResponseCodec.safeDecode({
        schemaVersion: 4,
        data: { ...data, entries },
      }).success).toBe(false);
    }
  });

  it('lists replacements after the additions by binary entry ID, without a slot or switch', () => {
    const replacement = (id: string, target = { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.status_bar' }) => ({
      entryId: id,
      kind: 'regex' as const,
      operation: 'replace' as const,
      target,
    });
    const first = replacement('entry_01890d57-02d8-7cc1-98a1-1234567890a1');
    const second = replacement('entry_01890d57-02d8-7cc1-98a1-1234567890a2', {
      packageId: dlcPackageId, entryId: 'entry_01890d57-02d8-7cc1-98a1-1234567890ff',
    });
    const data = { packageId, version: '1.2.0', contentVersion: dymodTestContentVersion, entries: [releaseEntry, first, second] };
    expect(releaseEntriesResponseCodec.currentSchema.safeParse({ schemaVersion: 4, data }).success).toBe(true);
    // A patch-only release lists its replacements alone.
    expect(releaseEntriesResponseCodec.currentSchema.safeParse({
      schemaVersion: 4, data: { ...data, entries: [first, second] },
    }).success).toBe(true);
    for (const entries of [
      [first, releaseEntry],
      [releaseEntry, second, first],
      [releaseEntry, { ...first, ordinal: 0 }],
      [releaseEntry, { ...first, defaultEnabled: true }],
      [releaseEntry, { ...first, target: undefined }],
    ]) {
      const parsed = releaseEntriesResponseCodec.currentSchema.safeParse({ schemaVersion: 4, data: { ...data, entries } });
      const stripped = parsed.success && JSON.stringify(parsed.data.data.entries) !== JSON.stringify(entries);
      expect(parsed.success && !stripped).toBe(false);
    }
  });

  it('names the card components that make a historical release ineligible', () => {
    expect(publicExactReleaseDetailSchema.safeParse({
      ...exactReleaseDetail,
      ineligibleComponentIds: ['daoyuan.realm.immortal', 'daoyuan.realm.xuantian'],
    }).success).toBe(true);
    for (const ineligibleComponentIds of [
      ['daoyuan.realm.xuantian', 'daoyuan.realm.immortal'],
      ['daoyuan.core'],
      [packageId],
    ]) {
      expect(publicExactReleaseDetailSchema.safeParse({ ...exactReleaseDetail, ineligibleComponentIds }).success).toBe(false);
    }
  });

  it('reads an overview written before it stated the cover as one without a cover', () => {
    const { thumbnail: _, ...earlier } = exactReleaseDetail;
    expect(publicExactReleaseDetailSchema.parse(earlier)).toEqual(exactReleaseDetail);
  });

  it('shares immutable release display bounds with authoring and artifacts', () => {
    expect(publicExactReleaseDetailSchema.safeParse({
      ...exactReleaseDetail,
      displayName: 't'.repeat(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH),
      summary: 's'.repeat(WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH),
    }).success).toBe(true);
    expect(publicExactReleaseDetailSchema.safeParse({
      ...exactReleaseDetail,
      displayName: 't'.repeat(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH + 1),
    }).success).toBe(false);
    expect(publicExactReleaseDetailSchema.safeParse({
      ...exactReleaseDetail,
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

  it.each([[1_024, true], [1_025, false]] as const)('checks %i public images in release counts and asset lists', (count, accepted) => {
    const assets = Array.from({ length: count }, (_, index) => {
      const sha256 = index.toString(16).padStart(64, '0');
      return {
        ...releaseAsset,
        assetId: `asset_01890d57-02d8-7cc1-98a1-${sha256.slice(-12)}`,
        sha256,
        blobId: `sha256:${sha256}`,
        path: `assets/portrait_${index}.webp`,
        url: `https://assets.example/packages/${sha256}.webp`,
      };
    });
    expect(publicExactReleaseDetailSchema.safeParse({
      ...exactReleaseDetail, contentCounts: { ...exactReleaseDetail.contentCounts, assets: count },
    }).success).toBe(accepted);
    expect(publicReleaseAssetsProjectionSchemaV1.safeParse({
      packageId, version: latestRelease.version, assets,
    }).success).toBe(accepted);
  });

  it('bounds public release images by the normalized image limits', () => {
    expect(publicReleaseAssetSchemaV1.safeParse({
      ...releaseAsset,
      width: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
      byteLength: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
      url: `https://assets.example/${'a'.repeat(WORKSHOP_PUBLIC_BLOB_URL_MAX_BYTES - 'https://assets.example/'.length)}`,
    }).success).toBe(true);
  });

  it.each([
    ['width', WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE + 1],
    ['height', WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE + 1],
    ['byteLength', WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES + 1],
    ['mimeType', 'image/png'],
    ['blobId', `sha256:${'0'.repeat(64)}`],
    ['url', `https://assets.example/${'a'.repeat(WORKSHOP_PUBLIC_BLOB_URL_MAX_BYTES)}`],
  ])('rejects an invalid public release image %s', (field, value) => {
    expect(publicReleaseAssetSchemaV1.safeParse({ ...releaseAsset, [field]: value }).success).toBe(false);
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
        tag: null,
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
        tag: null,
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
    expect(publicExactReleaseDetailSchema.parse({
      ...exactReleaseDetail,
      releaseId: '01890d57-02d8-7cc1-98a1-123456789abc',
      readme: '# private full content\n',
      dependencies: { 'daoyuan.core': '^5.2.0' },
      conflicts: {},
      entries: [releaseEntry],
      assets: [releaseAsset],
      sourceBindings: [],
      artifact: {
        ...exactReleaseDetail.artifact,
        pathname: 'packages/private-record/releases/1.2.0/artifact.dymod',
      },
    })).toEqual(exactReleaseDetail);
  });

  it('requires canonical release ordering and distinct relation roles', () => {
    expect(publicReleaseHistorySchemaV1.safeParse({
      packageId,
      type: 'mod',
      releases: [
        { ...latestRelease, availability: 'available' },
        {
          ...latestRelease,
          version: '1.1.0',
          availability: 'available',
          publishedAt: '2026-07-18T01:00:00Z',
        },
      ],
    }).success).toBe(true);
    expect(publicReleaseHistorySchemaV1.safeParse({
      packageId,
      type: 'mod',
      releases: [
        { ...latestRelease, version: '1.1.0', availability: 'available' },
        { ...latestRelease, availability: 'available' },
      ],
    }).success).toBe(false);
    expect(publicReleaseRelationsProjectionSchema.safeParse({
      packageId,
      version: exactReleaseDetail.version,
      availability: 'available',
      dependencies: [{ targetId: 'daoyuan.core', range: '^5.2.0', interpretedTargetId: null }],
      conflicts: [{ targetId: 'daoyuan.core', range: '*', interpretedTargetId: null }],
      ineligibleComponentIds: [],
      truncated: false,
      completeArtifactUrl: exactReleaseDetail.artifact.downloadUrl,
    }).success).toBe(false);
  });

  it('keeps signed relations as declared beside the target resolution reads', () => {
    const relations = {
      packageId,
      version: exactReleaseDetail.version,
      availability: 'available' as const,
      dependencies: [
        { targetId: 'daoyuan.realm.xuantian', range: '^5.5.0', interpretedTargetId: 'daoyuan.core' },
        { targetId: 'daoyuan.regex.workshop_character_injection', range: '^5.5.0', interpretedTargetId: 'dlc:daoyuan.workshop_character_pool' },
      ],
      conflicts: [{ targetId: 'daoyuan.realm.immortal', range: '<5.4.0', interpretedTargetId: null }],
      ineligibleComponentIds: ['daoyuan.realm.immortal'],
      truncated: false,
      completeArtifactUrl: exactReleaseDetail.artifact.downloadUrl,
    };
    expect(publicReleaseRelationsProjectionSchema.safeParse(relations).success).toBe(true);
    expect(publicReleaseRelationsProjectionSchema.safeParse({
      ...relations,
      dependencies: [{ targetId: 'daoyuan.core', range: '^5.5.0', interpretedTargetId: 'daoyuan.core' }],
    }).success).toBe(false);
    expect(publicReleaseRelationsProjectionSchema.safeParse({
      ...relations,
      conflicts: [{ ...relations.conflicts[0], interpretedTargetId: 'daoyuan.core' }],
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

    expect(packageListResponseDataSchemaV1.safeParse({
      items: [
        { ...newer, thumbnail: null },
        { ...older, thumbnail: null },
      ],
      nextCursor: null,
    }).success).toBe(true);
    expect(packageListResponseDataSchemaV1.safeParse({
      items: [
        { ...older, thumbnail: null },
        { ...newer, thumbnail: null },
      ],
      nextCursor: null,
    }).success).toBe(false);
  });

  it('models the core and published packages as the only targets', () => {
    expect(registryTargetSchema.safeParse({
      kind: 'core',
      targetId: 'daoyuan.core',
      availableVersions: ['5.2.0', '5.1.0'],
      availableVersionsTruncated: false,
      knownCoreDependencyPath: [],
    }).success).toBe(true);
    for (const target of [
      { kind: 'core', targetId: 'daoyuan.realm.xuantian' },
      { kind: 'component', targetId: 'daoyuan.core', displayName: 'DaoYuan Core' },
      { kind: 'component', targetId: 'daoyuan.realm.xuantian', displayName: 'Xuantian' },
    ]) {
      expect(registryTargetSchema.safeParse({
        ...target,
        availableVersions: ['5.2.0'],
        availableVersionsTruncated: false,
        knownCoreDependencyPath: [],
      }).success).toBe(false);
    }
    expect(registryTargetSchema.safeParse({
      kind: 'package',
      targetId: packageId,
      type: 'mod',
      latestRelease,
      publisher,
      availableVersions: ['1.2.0', '1.1.0'],
      availableVersionsTruncated: false,
      knownCoreDependencyPath: packageCorePath,
    }).success).toBe(true);
    expect(registryTargetSchema.parse({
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

    expect(registryTargetSchema.safeParse({
      kind: 'package',
      targetId: packageId,
      type: 'mod',
      latestRelease,
      publisher,
      availableVersions: ['1.2.0'],
      availableVersionsTruncated: false,
      knownCoreDependencyPath: [],
    }).success).toBe(false);
    expect(registryTargetSchema.safeParse({
      kind: 'package',
      targetId: packageId,
      type: 'mod',
      latestRelease,
      publisher,
      availableVersions: ['1.1.0'],
      availableVersionsTruncated: false,
      knownCoreDependencyPath: packageCorePath,
    }).success).toBe(false);
    expect(registryTargetSchema.safeParse({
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
    expect(registryTargetSchema.safeParse({
      kind: 'package',
      targetId: packageId,
      type: 'mod',
      latestRelease: { ...latestRelease, version: fullVersionPage[0] },
      publisher,
      availableVersions: fullVersionPage,
      availableVersionsTruncated: true,
      knownCoreDependencyPath: packageCorePath,
    }).success).toBe(true);
    expect(registryTargetSchema.safeParse({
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
    expect(registryTargetSchema.safeParse({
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
      (_, index) => {
        const targetId = `dlc:daoyuan.target_${index.toString().padStart(2, '0')}`;
        return {
          kind: 'package' as const,
          targetId,
          type: 'dlc' as const,
          latestRelease,
          publisher: null,
          availableVersions: [latestRelease.version],
          availableVersionsTruncated: false,
          knownCoreDependencyPath: [{ declaredById: targetId, targetId: 'daoyuan.core', range: '^5.2.0' }],
        };
      },
    );
    expect(registryTargetsResponseEnvelopeSchema.safeParse({
      schemaVersion: 2,
      data: { targets: targets.slice(0, MAX_REGISTRY_TARGETS_PAGE_SIZE), nextCursor: null },
    }).success).toBe(true);
    expect(registryTargetsResponseEnvelopeSchema.safeParse({
      schemaVersion: 2,
      data: { targets, nextCursor: null },
    }).success).toBe(false);
  });

  it('strips current target additions and rejects other target envelope versions', () => {
    const response = {
      schemaVersion: 2 as const,
      data: {
        targets: [{
          kind: 'core' as const,
          targetId: 'daoyuan.core' as const,
          availableVersions: ['5.2.0'],
          availableVersionsTruncated: false,
          knownCoreDependencyPath: [],
        }],
        nextCursor: null,
      },
    };
    expect(registryTargetsResponseEnvelopeSchema.safeParse({
      ...response,
      internal: true,
      data: { ...response.data, totalReleaseRows: 10_000 },
    })).toEqual({ success: true, data: response });
    // v1 offered card components; v3 is unknown.
    for (const schemaVersion of [1, 3]) {
      expect(registryTargetsResponseEnvelopeSchema.safeParse({ ...response, schemaVersion }).success).toBe(false);
    }
  });

  it('makes yanked detail and relation projections structurally read-only', () => {
    const yanked = {
      ...exactReleaseDetail,
      availability: 'yanked' as const,
      artifact: { ...exactReleaseDetail.artifact, downloadUrl: null },
    };
    expect(publicExactReleaseDetailSchema.parse(yanked)).toEqual(yanked);
    expect(publicExactReleaseDetailSchema.safeParse({
      ...yanked,
      artifact: exactReleaseDetail.artifact,
    }).success).toBe(false);
    expect(publicReleaseHistorySchemaV1.safeParse({
      packageId,
      type: 'mod',
      releases: [{ ...latestRelease, availability: 'yanked' }],
    }).success).toBe(true);
    expect(publicReleaseRelationsProjectionSchema.safeParse({
      packageId,
      version: exactReleaseDetail.version,
      availability: 'yanked',
      dependencies: [{ targetId: 'daoyuan.core', range: '^5.2.0', interpretedTargetId: null }],
      conflicts: [],
      ineligibleComponentIds: [],
      truncated: false,
      completeArtifactUrl: null,
    }).success).toBe(true);
  });

  it.each([
    contractCase('package list query', packageListQueryCodec, { query: null, type: 'all', tag: null, cursor: null, limit: 30 }),
    contractCase('publisher package list query', publisherPackageListQueryCodec, { query: null, cursor: null, limit: 30 }),
    contractCase('package detail response', packageDetailResponseCodec, { packageId, type: 'mod', publisher, latestRelease: exactReleaseDetail }),
    contractCase('release history response', releaseHistoryResponseCodec, { packageId, type: 'mod', releases: [{ ...latestRelease, availability: 'available' }] }),
    contractCase('exact release response', exactReleaseDetailResponseCodec, exactReleaseDetail),
    contractCase('release relations response', releaseRelationsResponseCodec, {
      packageId, version: exactReleaseDetail.version, availability: 'available',
      dependencies: [{ targetId: 'daoyuan.core', range: '^5.2.0', interpretedTargetId: null }], conflicts: [],
      ineligibleComponentIds: [], truncated: false, completeArtifactUrl: exactReleaseDetail.artifact.downloadUrl,
    }),
    contractCase('registry targets query', registryTargetsQueryCodec, { query: 'snow', cursor: null, limit: 20 }),
  ])(
    'roundtrips the $name envelope and rejects future versions', ({ name, encoded, data, decode }) => {
      const expected = { success: true, data: { schemaVersion: encoded.schemaVersion, data } };
      expect(decode(encoded)).toEqual(expected);
      expect(decode({ ...encoded, schemaVersion: encoded.schemaVersion + 1 }).success).toBe(false);
      expect(decode({ ...encoded, unknownEnvelopeField: name })).toEqual(expected);
      expect(decode({ ...encoded, data: { ...encoded.data, unknownDataField: name } })).toEqual(expected);
    },
  );

  it('keeps registry error codes strict and transport-independent', () => {
    const error = new WorkshopRegistryError('PACKAGE_NOT_FOUND', 'Package not found');

    expect(error).toMatchObject({
      name: 'WorkshopRegistryError',
      code: 'PACKAGE_NOT_FOUND',
    });
    expect(workshopRegistryErrorCodeSchema.safeParse('INVALID_HTTP_METHOD').success)
      .toBe(false);
  });
});
