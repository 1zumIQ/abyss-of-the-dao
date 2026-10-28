import { registryArtifactDownloadApiPath } from '@daoyuan/domain/registry/artifact-download';
import { DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE } from '@daoyuan/domain/dymod/media-types';

import { describe, expect, it } from 'vitest';

import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  WORKSHOP_DISPLAY_LABEL_MAX_LENGTH,
  WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH,
  WORKSHOP_PACKAGE_TITLE_MAX_LENGTH,
} from '@daoyuan/domain/mod-content';
import { dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

import {
  MAX_REGISTRY_TARGET_CORE_PATH_STEPS,
  MAX_REGISTRY_TARGETS_PAGE_SIZE,
  WorkshopRegistryError,
  exactReleaseDetailResponseCodec,
  packageDetailResponseCodec,
  packageListQueryCodec,
  packageListResponseEnvelopeSchemaV1,
  publicExactReleaseDetailSchema,
  publicPackageListItemSchemaV1,
  publicReleaseAssetSchemaV1,
  publicReleaseHistorySchemaV1,
  publicReleaseOverviewSchemaV2,
  publicReleaseRelationsProjectionSchemaV1,
  publisherPackageListQueryCodec,
  registryTargetSchemaV1,
  registryTargetsQueryCodec,
  registryTargetsResponseEnvelopeSchemaV1,
  releaseEntriesResponseCodec,
  releaseHistoryResponseCodec,
  releaseRelationsResponseCodec,
  workshopRegistryErrorCodeSchema,
  type PublicExactReleaseDetail,
  type PublicPackageListItemV1,
  type PublicPublisherSummaryV1,
  type PublicReleaseOverviewV2,
} from '.';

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

const exactRelease: PublicReleaseOverviewV2 = {
  packageId,
  type: 'mod',
  version: latestRelease.version,
  availability: 'available',
  displayName: latestRelease.displayName,
  summary: latestRelease.summary,
  tags: latestRelease.tags,
  contentCounts: {
    openingPresets: 0, worldbook: 1, character: 0, regex: 0, assets: 1,
  },
  relationCounts: { dependencies: 1, conflicts: 0 },
  hasReadme: true,
  artifact: {
    sha256: 'c'.repeat(64),
    byteLength: 4_096,
    contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
    downloadUrl: registryArtifactDownloadApiPath(packageId, latestRelease.version),
  },
  publishedAt: latestRelease.publishedAt,
};

const exactReleaseDetail: PublicExactReleaseDetail = {
  contentVersion: dymodTestContentVersion,
  packageId: exactRelease.packageId,
  type: exactRelease.type,
  version: exactRelease.version,
  availability: 'available',
  displayName: exactRelease.displayName,
  summary: exactRelease.summary,
  tags: exactRelease.tags,
  contentCounts: { ...exactRelease.contentCounts, script: 0 },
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
  it('validates historical overview responses before adding empty preset counts', () => {
    const historicalRelease = {
      ...exactRelease,
      contentCounts: { worldbook: 1, character: 0, regex: 0, assets: 1 },
    };
    expect(exactReleaseDetailResponseCodec.decode({
      schemaVersion: 1,
      data: historicalRelease,
    })).toEqual({ schemaVersion: 3, data: exactReleaseDetail });
    expect(packageDetailResponseCodec.decode({
      schemaVersion: 1,
      data: { packageId, type: 'mod', publisher, latestRelease: historicalRelease },
    })).toEqual({
      schemaVersion: 3,
      data: { packageId, type: 'mod', publisher, latestRelease: exactReleaseDetail },
    });
    expect(packageDetailResponseCodec.decode({
      schemaVersion: 1,
      data: { packageId, type: 'mod', publisher, latestRelease: null },
    }).data.latestRelease).toBeNull();

    for (const invalidRelease of [
      { ...historicalRelease, relationCounts: { dependencies: 0, conflicts: 0 } },
      {
        ...historicalRelease,
        contentCounts: { worldbook: 0, character: 0, regex: 0, assets: 0, openingPresets: 1 },
      },
    ]) {
      expect(exactReleaseDetailResponseCodec.safeDecode({
        schemaVersion: 1, data: invalidRelease,
      }).success).toBe(false);
      expect(packageDetailResponseCodec.safeDecode({
        schemaVersion: 1,
        data: { packageId, type: 'mod', publisher, latestRelease: invalidRelease },
      }).success).toBe(false);
    }
  });

  it('reads the shipped release-reader bytes frozen at their e693288 writers', () => {
    // Frozen bytes of the e693288 Registry HTTP writers. The v1 exact release,
    // package detail, and release entries branches predate the opening-preset
    // and empty-entries widening; the remaining lineages are single-version,
    // so their fixtures pin the current reader against the shipped shape.
    const exactReleaseV1 = decodeFrozenBytes(
      exactReleaseDetailResponseCodec,
      '{"schemaVersion":1,"data":{"packageId":"mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","type":"mod","version":"1.2.0","availability":"available","displayName":"Snow","summary":"A quiet snow package","tags":["story"],"contentCounts":{"worldbook":1,"character":0,"regex":0,"assets":1},"relationCounts":{"dependencies":1,"conflicts":0},"hasReadme":true,"artifact":{"sha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","byteLength":4096,"contentType":"application/octet-stream","downloadUrl":"/workshop/api/registry/packages/mod%3Apub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow/releases/1.2.0/artifact"},"publishedAt":"2026-07-19T02:00:00.000Z"}}',
    );
    expect(exactReleaseV1.schemaVersion).toBe(3);
    expect(exactReleaseV1.data.contentCounts).toEqual({
      openingPresets: 0, worldbook: 1, character: 0, regex: 0, script: 0, assets: 1,
    });
    expect(exactReleaseV1.data.relationCounts).toEqual({ dependencies: 1, conflicts: 0 });
    expect(exactReleaseV1.data.artifact.downloadUrl).toBe(
      '/workshop/api/registry/packages/mod%3Apub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow/releases/1.2.0/artifact',
    );

    const packageDetailV1 = decodeFrozenBytes(
      packageDetailResponseCodec,
      '{"schemaVersion":1,"data":{"packageId":"mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","type":"mod","publisher":{"publisherId":"pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","currentDisplayName":"Snow Author","currentAvatarUrl":null},"latestRelease":{"packageId":"mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","type":"mod","version":"1.2.0","availability":"available","displayName":"Snow","summary":"A quiet snow package","tags":["story"],"contentCounts":{"worldbook":1,"character":0,"regex":0,"assets":1},"relationCounts":{"dependencies":1,"conflicts":0},"hasReadme":true,"artifact":{"sha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","byteLength":4096,"contentType":"application/octet-stream","downloadUrl":"/workshop/api/registry/packages/mod%3Apub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow/releases/1.2.0/artifact"},"publishedAt":"2026-07-19T02:00:00.000Z"}}}',
    );
    expect(packageDetailV1.schemaVersion).toBe(3);
    expect(packageDetailV1.data.latestRelease?.contentCounts.openingPresets).toBe(0);
    expect(packageDetailV1.data.latestRelease?.contentCounts.script).toBe(0);
    expect(decodeFrozenBytes(
      packageDetailResponseCodec,
      '{"schemaVersion":1,"data":{"packageId":"dlc:daoyuan.winter","type":"dlc","publisher":null,"latestRelease":null}}',
    ).data.latestRelease).toBeNull();

    const releaseEntriesV1 = decodeFrozenBytes(
      releaseEntriesResponseCodec,
      '{"schemaVersion":1,"data":{"packageId":"dlc:daoyuan.winter","version":"2.0.0","entries":[{"entryId":"entry_01890d57-02d8-7cc1-98a1-123456789abc","kind":"worldbook","ordinal":0,"defaultEnabled":true}]}}',
    );
    expect(releaseEntriesV1).toEqual({
      schemaVersion: 3,
      data: {
        packageId: 'dlc:daoyuan.winter',
        version: '2.0.0',
        contentVersion: dymodTestContentVersion,
        entries: [releaseEntry],
      },
    });

    // Frozen bytes of the v2 writers before script counts and script entries.
    const exactReleaseV2 = decodeFrozenBytes(
      exactReleaseDetailResponseCodec,
      '{"schemaVersion":2,"data":{"packageId":"mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow","type":"mod","version":"1.2.0","availability":"available","displayName":"Snow","summary":"A quiet snow package","tags":["story"],"contentCounts":{"worldbook":0,"character":0,"regex":0,"assets":0,"openingPresets":1},"relationCounts":{"dependencies":0,"conflicts":0},"hasReadme":true,"artifact":{"sha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","byteLength":4096,"contentType":"application/octet-stream","downloadUrl":"/workshop/api/registry/packages/mod%3Apub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow/releases/1.2.0/artifact"},"publishedAt":"2026-07-19T02:00:00.000Z"}}',
    );
    expect(exactReleaseV2.schemaVersion).toBe(3);
    expect(exactReleaseV2.data.contentCounts).toEqual({
      openingPresets: 1, worldbook: 0, character: 0, regex: 0, script: 0, assets: 0,
    });
    expect(decodeFrozenBytes(
      packageDetailResponseCodec,
      '{"schemaVersion":2,"data":{"packageId":"dlc:daoyuan.winter","type":"dlc","publisher":null,"latestRelease":null}}',
    )).toEqual({
      schemaVersion: 3,
      data: { packageId: 'dlc:daoyuan.winter', type: 'dlc', publisher: null, latestRelease: null },
    });
    expect(decodeFrozenBytes(
      releaseEntriesResponseCodec,
      '{"schemaVersion":2,"data":{"packageId":"dlc:daoyuan.winter","version":"2.0.0","entries":[]}}',
    )).toEqual({
      schemaVersion: 3,
      data: { packageId: 'dlc:daoyuan.winter', version: '2.0.0', contentVersion: dymodTestContentVersion, entries: [] },
    });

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

    expect(decodeFrozenBytes(
      releaseRelationsResponseCodec,
      '{"schemaVersion":1,"data":{"packageId":"dlc:daoyuan.winter","version":"2.0.0","availability":"available","dependencies":[{"targetId":"daoyuan.core","range":"^5.2.0"}],"conflicts":[],"truncated":false,"completeArtifactUrl":"/workshop/api/registry/packages/dlc%3Adaoyuan.winter/releases/2.0.0/artifact"}}',
    ).data).toEqual({
      packageId: 'dlc:daoyuan.winter',
      version: '2.0.0',
      availability: 'available',
      dependencies: [{ targetId: 'daoyuan.core', range: '^5.2.0' }],
      conflicts: [],
      truncated: false,
      completeArtifactUrl:
        '/workshop/api/registry/packages/dlc%3Adaoyuan.winter/releases/2.0.0/artifact',
    });
  });

  it('reads pure-preset v2 detail responses and writes them as v3 with zero scripts', () => {
    const presetRelease = {
      ...exactRelease,
      contentCounts: { worldbook: 0, character: 0, regex: 0, assets: 0, openingPresets: 1 },
      relationCounts: { dependencies: 0, conflicts: 0 },
    };
    const currentPresetRelease = {
      ...presetRelease,
      contentVersion: dymodTestContentVersion,
      contentCounts: { ...presetRelease.contentCounts, script: 0 },
    };
    expect(exactReleaseDetailResponseCodec.decode({ schemaVersion: 2, data: presetRelease }))
      .toEqual({ schemaVersion: 3, data: currentPresetRelease });
    expect(packageDetailResponseCodec.decode({
      schemaVersion: 2,
      data: { packageId, type: 'mod', publisher, latestRelease: presetRelease },
    }).data.latestRelease).toEqual(currentPresetRelease);
    expect(exactReleaseDetailResponseCodec.encode(currentPresetRelease))
      .toEqual({ schemaVersion: 3, data: currentPresetRelease });
    expect(exactReleaseDetailResponseCodec.safeDecode({
      schemaVersion: 1, data: presetRelease,
    }).success).toBe(false);
    expect(exactReleaseDetailResponseCodec.safeDecode({
      schemaVersion: 2,
      data: { ...presetRelease, contentCounts: { ...presetRelease.contentCounts, openingPresets: 0 } },
    }).success).toBe(false);
  });

  it('writes script counts only in v3 detail responses', () => {
    const scriptRelease = {
      ...exactReleaseDetail,
      contentCounts: { worldbook: 0, character: 0, regex: 0, script: 2, assets: 0, openingPresets: 0 },
    };
    const releaseResponse = exactReleaseDetailResponseCodec.encode(scriptRelease);
    const packageResponse = packageDetailResponseCodec.encode({
      packageId, type: 'mod', publisher, latestRelease: scriptRelease,
    });
    expect(releaseResponse).toEqual({ schemaVersion: 3, data: scriptRelease });
    expect(packageResponse.schemaVersion).toBe(3);
    expect(exactReleaseDetailResponseCodec.decode(releaseResponse)).toEqual(releaseResponse);
    expect(packageDetailResponseCodec.decode(packageResponse)).toEqual(packageResponse);
    // A script-only release cannot be described by the historical counts.
    for (const schemaVersion of [1, 2]) {
      expect(exactReleaseDetailResponseCodec.safeDecode({
        ...releaseResponse, schemaVersion,
      }).success).toBe(false);
      expect(packageDetailResponseCodec.safeDecode({
        ...packageResponse, schemaVersion,
      }).success).toBe(false);
    }
    for (const script of [0, -1]) {
      expect(exactReleaseDetailResponseCodec.safeDecode({
        ...releaseResponse,
        data: { ...scriptRelease, contentCounts: { ...scriptRelease.contentCounts, script } },
      }).success).toBe(false);
    }
  });

  it('retains nonempty v1 entry inventories while allowing empty v2 inventories', () => {
    const current = releaseEntriesResponseCodec.encode({ contentVersion: dymodTestContentVersion, packageId, version: '1.2.0', entries: [] });
    expect(current.schemaVersion).toBe(3);
    expect(releaseEntriesResponseCodec.decode(current)).toEqual(current);
    expect(releaseEntriesResponseCodec.decode({ ...current, schemaVersion: 2 })).toEqual(current);
    expect(releaseEntriesResponseCodec.safeDecode({ ...current, schemaVersion: 1 }).success).toBe(false);
    expect(releaseEntriesResponseCodec.decode({
      schemaVersion: 1,
      data: { ...current.data, entries: [releaseEntry] },
    })).toEqual({ schemaVersion: 3, data: { ...current.data, entries: [releaseEntry] } });
    expect(releaseEntriesResponseCodec.safeDecode({ ...current, schemaVersion: 4 }).success).toBe(false);
    for (const schemaVersion of [1, 2, 3]) {
      expect(releaseEntriesResponseCodec.safeDecode({
        schemaVersion,
        data: { ...current.data, entries: [{ ...releaseEntry, ordinal: 1 }] },
      }).success).toBe(false);
      expect(releaseEntriesResponseCodec.safeDecode({
        schemaVersion,
        data: { ...current.data, entries: [releaseEntry, { ...releaseEntry, ordinal: 1 }] },
      }).success).toBe(false);
    }
  });

  it('lists script entries after Regex entries only in v3 inventories', () => {
    const regexEntry = {
      entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789abd',
      kind: 'regex' as const,
      ordinal: 0,
      defaultEnabled: false,
    };
    const scriptEntries = [0, 1].map((ordinal) => ({
      entryId: `entry_01890d57-02d8-7cc1-98a1-12345678900${ordinal}`,
      kind: 'script' as const,
      ordinal,
      defaultEnabled: ordinal === 0,
    }));
    const data = {
      packageId,
      version: '1.2.0',
      contentVersion: dymodTestContentVersion,
      entries: [releaseEntry, regexEntry, ...scriptEntries],
    };
    expect(releaseEntriesResponseCodec.encode(data)).toEqual({ schemaVersion: 3, data });
    expect(releaseEntriesResponseCodec.decode({ schemaVersion: 3, data })).toEqual({ schemaVersion: 3, data });
    for (const schemaVersion of [1, 2]) {
      expect(releaseEntriesResponseCodec.safeDecode({ schemaVersion, data }).success).toBe(false);
    }
    for (const entries of [
      [releaseEntry, scriptEntries[0], regexEntry],
      [scriptEntries[0], releaseEntry],
      [releaseEntry, scriptEntries[1]],
      [releaseEntry, scriptEntries[0], scriptEntries[0]],
    ]) {
      expect(releaseEntriesResponseCodec.safeDecode({
        schemaVersion: 3,
        data: { ...data, entries },
      }).success).toBe(false);
    }
  });

  it('shares immutable release display bounds with authoring and artifacts', () => {
    expect(publicReleaseOverviewSchemaV2.safeParse({
      ...exactRelease,
      displayName: 't'.repeat(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH),
      summary: 's'.repeat(WORKSHOP_PACKAGE_SUMMARY_MAX_LENGTH),
    }).success).toBe(true);
    expect(publicReleaseOverviewSchemaV2.safeParse({
      ...exactRelease,
      displayName: 't'.repeat(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH + 1),
    }).success).toBe(false);
    expect(publicReleaseOverviewSchemaV2.safeParse({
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
    expect(publicReleaseOverviewSchemaV2.parse(exactRelease)).toEqual(exactRelease);

    expect(publicReleaseOverviewSchemaV2.parse({
      ...exactRelease,
      releaseId: '01890d57-02d8-7cc1-98a1-123456789abc',
    })).toEqual(exactRelease);
    expect(publicReleaseOverviewSchemaV2.parse({
      ...exactRelease,
      readme: '# private full content\n',
      dependencies: { 'daoyuan.core': '^5.2.0' },
      conflicts: {},
      entries: [releaseEntry],
      assets: [releaseAsset],
    })).toEqual(exactRelease);
    expect(publicReleaseOverviewSchemaV2.parse({
      ...exactRelease,
      artifact: {
        ...exactRelease.artifact,
        pathname: 'packages/private-record/releases/1.2.0/artifact.dymod',
      },
    })).toEqual(exactRelease);
    expect(publicReleaseOverviewSchemaV2.parse({
      ...exactRelease,
      sourceBindings: [],
    })).toEqual(exactRelease);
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

    expect(packageListResponseEnvelopeSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        items: [
          { ...newer, thumbnail: null },
          { ...older, thumbnail: null },
        ],
        nextCursor: null,
      },
    }).success).toBe(true);
    expect(packageListResponseEnvelopeSchemaV1.safeParse({
      schemaVersion: 1,
      data: {
        items: [
          { ...older, thumbnail: null },
          { ...newer, thumbnail: null },
        ],
        nextCursor: null,
      },
    }).success).toBe(false);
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
    expect(registryTargetsResponseEnvelopeSchemaV1.safeParse({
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

    const response = {
      schemaVersion: 1 as const,
      data: {
        targets: [{
          kind: 'component' as const,
          targetId: 'daoyuan.core',
          displayName: 'DaoYuan Core',
          availableVersions: ['5.2.0'],
          availableVersionsTruncated: false,
          knownCoreDependencyPath: [],
        }],
        nextCursor: null,
      },
    };
    expect(registryTargetsResponseEnvelopeSchemaV1.safeParse({
      ...response,
      internal: true,
      data: { ...response.data, totalReleaseRows: 10_000 },
    })).toEqual({ success: true, data: response });
    expect(registryTargetsResponseEnvelopeSchemaV1.safeParse({
      ...response,
      schemaVersion: 2,
    }).success).toBe(false);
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
    expect(publicReleaseRelationsProjectionSchemaV1.safeParse({
      packageId,
      version: exactRelease.version,
      availability: 'yanked',
      dependencies: [{ targetId: 'daoyuan.core', range: '^5.2.0' }],
      conflicts: [],
      truncated: false,
      completeArtifactUrl: null,
    }).success).toBe(true);
  });

  it('roundtrips every retained current envelope codec and rejects future versions', () => {
    const cases = [
      {
        name: 'package list query',
        encoded: packageListQueryCodec.encode({
          query: null,
          type: 'all',
          tag: null,
          cursor: null,
          limit: 30,
        }),
        decode: (value: unknown) => packageListQueryCodec.safeDecode(value),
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
          latestRelease: exactReleaseDetail,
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
        encoded: exactReleaseDetailResponseCodec.encode(exactReleaseDetail),
        decode: (value: unknown) => exactReleaseDetailResponseCodec.safeDecode(value),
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
        name: 'registry targets query',
        encoded: registryTargetsQueryCodec.encode({
          query: 'snow',
          cursor: null,
          limit: 20,
        }),
        decode: (value: unknown) => registryTargetsQueryCodec.safeDecode(value),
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
