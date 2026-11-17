import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import { loadPublishedCardManifest } from '@daoyuan/card-data/manifests';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  REGISTRY_SNAPSHOT_PUBLICATION_SOURCE_MAX_CANONICAL_BYTES,
  registryReleasePublishedMutationSchemaV2,
  registrySnapshotPublicationSourceCodec,
  type RegistryReleasePublishedMutationV5,
  type RegistrySnapshotPublicationSourceDataV5,
} from './snapshot-publication';
import {
  registryAvailablePackageReleaseSchemaV6,
  registryAvailablePackageSchemaV2,
  registryAvailablePackageSchemaV6,
  registryWithdrawnPackageSchemaV2,
} from '@daoyuan/domain/registry/snapshot';

const sha = (character: string) => character.repeat(64);
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageRecordId = '018f0000-0000-7000-8000-000000000001';
const releasePublicationId = '018f0000-0000-7000-8000-000000000010';
const plannedReleaseId = '018f0000-0000-7000-8000-000000000011';
const releaseId = '018f0000-0000-7000-8000-000000000012';
const packageId = `mod:${publisherId}.publication_fixture`;
const artifactPathname =
  `packages/${packageRecordId}/releases/1.0.0/artifact.dymod`;

const publisher = {
  publisherId,
  currentDisplayName: 'Publication publisher',
  currentAvatarUrl: null,
} as const;

const release = registryAvailablePackageReleaseSchemaV6.parse({
  version: '1.0.0',
  availability: 'available',
  displayName: 'Publication fixture',
  summary: 'A frozen Registry publication source',
  tags: ['story'],
  publishedAt: '2026-07-20T00:00:00.000Z',
  contentVersion: 1,
  counts: {
    openingPresets: 0,
    dependencies: 1,
    conflicts: 0,
    worldbookEntries: 1,
    characterEntries: 0,
    regexEntries: 0,
    scriptEntries: 0,
    styles: 0,
    assets: 0,
  },
  dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
  conflicts: {},
  thumbnail: null,
  releaseDocument: {
    pathname: `packages/${packageRecordId}/releases/1.0.0/release-document.json`,
    sha256: sha('b'),
    byteLength: 1_024,
    mediaType: 'application/json',
  },
  artifact: {
    sha256: sha('c'),
    byteLength: 2_048,
    mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
  },
});

const availablePackage = registryAvailablePackageSchemaV6.parse({
  packageId,
  type: 'mod',
  availability: 'available',
  publisher,
  releases: [release],
});

/** Source v2/v3 release projections predate script counts. */
const { scriptEntries: _scriptEntries, ...historicalCounts } = release.counts;
const { contentVersion: _contentVersion, ...untaggedRelease } = release;
const historicalRelease = { ...untaggedRelease, counts: historicalCounts };

const withdrawnPackage = registryWithdrawnPackageSchemaV2.parse({
  packageId,
  availability: 'withdrawn',
  releases: [{
    version: release.version,
    artifact: { sha256: release.artifact.sha256 },
    dependencies: release.dependencies,
    conflicts: release.conflicts,
  }],
});

const publisherAuthority = {
  type: 'mod',
  publisher: {
    publisherId,
    publicProjectionRevision: 3,
    publicProjectionChangedAt: '2026-07-20T00:30:00.000Z',
  },
} as const;

const releasePublished: RegistryReleasePublishedMutationV5 = {
  kind: 'release_published',
  releasePublicationId,
  plannedReleaseId,
  package: {
    packageRecordId,
    packageId,
    type: 'mod',
    publisher,
  },
  release,
  targetPackage: availablePackage,
  publisherAuthority,
};

const historicalReleasePublished = registryReleasePublishedMutationSchemaV2.parse({
  ...releasePublished,
  release: historicalRelease,
  targetPackage: registryAvailablePackageSchemaV2.parse({ ...availablePackage, releases: [historicalRelease] }),
});

/** The issues of a rejected encode or decode, with union branches flattened. */
function rejectionIssues(run: () => unknown): z.core.$ZodIssue[] {
  try {
    run();
  } catch (error) {
    if (!(error instanceof z.ZodError)) throw error;
    const flatten = (issues: readonly z.core.$ZodIssue[]): z.core.$ZodIssue[] => issues.flatMap((issue) => (
      issue.code === 'invalid_union'
        ? issue.errors.flatMap((branch) => flatten(branch).map((nested) => ({
          ...nested,
          path: [...issue.path, ...nested.path],
        })))
        : [issue]
    ));
    return flatten(error.issues);
  }
  throw new Error('Expected the source to be rejected');
}

const issueAt = (code: z.core.$ZodIssue['code'], path: PropertyKey[]) => expect.objectContaining({ code, path });

const encodeInvalidSource = (input: unknown) => (
  registrySnapshotPublicationSourceCodec.encode(
    input as RegistrySnapshotPublicationSourceDataV5,
  )
);

describe('RegistrySnapshot publication source envelope', () => {
  it('reads a frozen V1 source under its original nested schemas before adding zero preset counts', () => {
    const {openingPresets, ...counts} = historicalReleasePublished.release.counts;
    expect(openingPresets).toBe(0);
    const v1Release = {...historicalReleasePublished.release, counts};
    const historical = {schemaVersion: 1, data: {...historicalReleasePublished, release: v1Release, targetPackage: {...historicalReleasePublished.targetPackage, releases: [v1Release]}}};
    expect(registrySnapshotPublicationSourceCodec.decode(historical)).toEqual({schemaVersion: 5, data: releasePublished});
    expect(rejectionIssues(() => registrySnapshotPublicationSourceCodec.decode({schemaVersion: 1, data: historicalReleasePublished})))
      .toContainEqual(expect.objectContaining({ code: 'unrecognized_keys', keys: ['openingPresets'] }));
  });

  it('reads the shipped V1/V2 source bytes frozen at their e693288 writers', () => {
    // Frozen bytes of the e693288 V1 writer and the post-release V2 writer.
    // Historical release and restored mutations normalize zero preset counts
    // onto the current V3 reader.
    const frozenV1ReleaseJson = '{"version":"1.0.0","availability":"available","displayName":"Publication fixture","summary":"A frozen Registry publication source","tags":["story"],"publishedAt":"2026-07-20T00:00:00.000Z","counts":{"dependencies":1,"conflicts":0,"worldbookEntries":1,"characterEntries":0,"regexEntries":0,"styles":0,"assets":0},"dependencies":{"daoyuan.core":">=5.2.0 <6.0.0"},"conflicts":{},"thumbnail":null,"releaseDocument":{"pathname":"packages/018f0000-0000-7000-8000-000000000001/releases/1.0.0/release-document.json","sha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","byteLength":1024,"mediaType":"application/json"},"artifact":{"sha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","byteLength":2048,"mediaType":"application/vnd.daoyuan.dymod+zip"}}';
    const frozenV2ReleaseJson = frozenV1ReleaseJson.replace(
      '"counts":{"dependencies":1',
      '"counts":{"openingPresets":0,"dependencies":1',
    );

    const v1Published = decodeFrozenBytes(registrySnapshotPublicationSourceCodec, `{"schemaVersion":1,"data":{"kind":"release_published","releasePublicationId":"018f0000-0000-7000-8000-000000000010","plannedReleaseId":"018f0000-0000-7000-8000-000000000011","package":{"packageRecordId":"018f0000-0000-7000-8000-000000000001","packageId":"dlc:daoyuan.publication","type":"dlc","publisher":null},"release":${frozenV1ReleaseJson},"targetPackage":{"packageId":"dlc:daoyuan.publication","type":"dlc","availability":"available","publisher":null,"releases":[${frozenV1ReleaseJson}]},"publisherAuthority":{"type":"dlc","publisher":null}}}`);
    expect(v1Published.schemaVersion).toBe(5);
    if (v1Published.data.kind !== 'release_published') throw new Error('Expected a published source');
    expect(v1Published.data.release.counts.openingPresets).toBe(0);
    expect(v1Published.data.release.counts.scriptEntries).toBe(0);
    expect(v1Published.data.targetPackage.releases[0]!.counts.openingPresets).toBe(0);
    expect(v1Published.data.targetPackage.releases[0]!.counts.scriptEntries).toBe(0);

    const v2Published = decodeFrozenBytes(registrySnapshotPublicationSourceCodec, `{"schemaVersion":2,"data":{"kind":"release_published","releasePublicationId":"018f0000-0000-7000-8000-000000000010","plannedReleaseId":"018f0000-0000-7000-8000-000000000011","package":{"packageRecordId":"018f0000-0000-7000-8000-000000000001","packageId":"dlc:daoyuan.publication","type":"dlc","publisher":null},"release":${frozenV2ReleaseJson},"targetPackage":{"packageId":"dlc:daoyuan.publication","type":"dlc","availability":"available","publisher":null,"releases":[${frozenV2ReleaseJson}]},"publisherAuthority":{"type":"dlc","publisher":null}}}`);
    expect(v2Published.schemaVersion).toBe(5);
    if (v2Published.data.kind !== 'release_published') throw new Error('Expected a published source');
    expect(v2Published.data.release.counts.openingPresets).toBe(0);
    expect(v2Published.data.release.counts.scriptEntries).toBe(0);
    const v3Published = decodeFrozenBytes(registrySnapshotPublicationSourceCodec, `{"schemaVersion":3,"data":{"kind":"release_published","releasePublicationId":"018f0000-0000-7000-8000-000000000010","plannedReleaseId":"018f0000-0000-7000-8000-000000000011","package":{"packageRecordId":"018f0000-0000-7000-8000-000000000001","packageId":"dlc:daoyuan.publication","type":"dlc","publisher":null},"release":${frozenV2ReleaseJson},"targetPackage":{"packageId":"dlc:daoyuan.publication","type":"dlc","availability":"available","publisher":null,"releases":[${frozenV2ReleaseJson}]},"publisherAuthority":{"type":"dlc","publisher":null}}}`);
    expect(v3Published).toEqual(v2Published);
    const scriptCountInV3 = frozenV2ReleaseJson.replace('"regexEntries":0', '"regexEntries":0,"scriptEntries":0');
    expect(registrySnapshotPublicationSourceCodec.safeDecode(JSON.parse(`{"schemaVersion":3,"data":{"kind":"release_published","releasePublicationId":"018f0000-0000-7000-8000-000000000010","plannedReleaseId":"018f0000-0000-7000-8000-000000000011","package":{"packageRecordId":"018f0000-0000-7000-8000-000000000001","packageId":"dlc:daoyuan.publication","type":"dlc","publisher":null},"release":${scriptCountInV3},"targetPackage":{"packageId":"dlc:daoyuan.publication","type":"dlc","availability":"available","publisher":null,"releases":[${scriptCountInV3}]},"publisherAuthority":{"type":"dlc","publisher":null}}}`)).success).toBe(false);

    const v1Restored = decodeFrozenBytes(registrySnapshotPublicationSourceCodec, `{"schemaVersion":1,"data":{"kind":"package_restored","packageRecordId":"018f0000-0000-7000-8000-000000000001","availabilityRevision":2,"availabilityUpdatedAt":"2026-07-20T02:00:00.000Z","package":{"packageId":"dlc:daoyuan.publication","type":"dlc","availability":"available","publisher":null,"releases":[${frozenV1ReleaseJson}]}}}`);
    expect(v1Restored.schemaVersion).toBe(5);
    if (v1Restored.data.kind !== 'package_restored') throw new Error('Expected a restored source');
    expect(v1Restored.data.kind).toBe('package_restored');
    expect(v1Restored.data.package.releases[0]!.counts.openingPresets).toBe(0);
    expect(v1Restored.data.package.releases[0]!.counts.scriptEntries).toBe(0);

    expect(registrySnapshotPublicationSourceCodec.safeDecode({
      schemaVersion: 6,
      data: { kind: 'snapshot_renewal', indexIdentity: { sha256: sha('d'), byteLength: 4_096 } },
    }).success).toBe(false);
  });

  it('reads frozen V2 facts and writes current avatar changes', () => {
    const historical = { schemaVersion: 2, data: historicalReleasePublished };
    expect(registrySnapshotPublicationSourceCodec.decode(historical)).toEqual({ schemaVersion: 5, data: releasePublished });
    expect(historical.schemaVersion).toBe(2);
    const source = { kind: 'publisher_profile_changed' as const, publisherId, publisher: {
      ...publisher, currentAvatarUrl: 'https://cdn.discordapp.com/avatars/123/abcdef.webp?size=128',
    }, publicProjectionRevision: 4, publicProjectionChangedAt: '2026-09-13T00:00:00.000Z' };
    expect(registrySnapshotPublicationSourceCodec.encode(source)).toEqual({ schemaVersion: 5, data: source });
    expect(rejectionIssues(() => registrySnapshotPublicationSourceCodec.decode({ schemaVersion: 2, data: source })))
      .toContainEqual(issueAt('invalid_type', ['data', 'publisher', 'currentAvatarUrl']));
  });

  it('writes only the current version and freezes publication ledger identity', () => {
    const encoded = registrySnapshotPublicationSourceCodec.encode(releasePublished);

    expect(encoded.schemaVersion).toBe(5);
    expect(rejectionIssues(() => registrySnapshotPublicationSourceCodec.decode({ schemaVersion: 3, data: releasePublished })))
      .toContainEqual(expect.objectContaining({ code: 'unrecognized_keys', keys: ['contentVersion'] }));
    expect(encoded.data).toMatchObject({ releasePublicationId, plannedReleaseId });
    expect(registrySnapshotPublicationSourceCodec.decode(encoded)).toEqual(encoded);
  });

  it('freezes package-shared thumbnails only in source v5', () => {
    const thumbnail = {
      pathname: `packages/${packageRecordId}/assets/${sha('e')}.webp`,
      sha256: sha('e'),
      byteLength: 512,
      mediaType: 'image/webp',
      width: 64,
      height: 96,
      blurDataURL: 'data:image/webp;base64,AAAA',
    } as const;
    const sharedRelease = { ...release, counts: { ...release.counts, assets: 1 }, thumbnail };
    const shared: RegistryReleasePublishedMutationV5 = {
      ...releasePublished,
      release: sharedRelease,
      targetPackage: { ...availablePackage, releases: [sharedRelease] },
    };
    const encoded = registrySnapshotPublicationSourceCodec.encode(shared);

    expect(encoded).toEqual({ schemaVersion: 5, data: shared });
    expect(registrySnapshotPublicationSourceCodec.decode(encoded)).toEqual(encoded);
    // Source v4 froze Index v5 projections, whose thumbnails are release-keyed.
    expect(registrySnapshotPublicationSourceCodec.safeDecode({ schemaVersion: 4, data: shared }).success).toBe(false);
    const otherPackageThumbnail = {
      ...thumbnail,
      pathname: `packages/018f0000-0000-7000-8000-000000000002/assets/${sha('e')}.webp`,
    };
    expect(rejectionIssues(() => encodeInvalidSource({
      ...shared,
      release: { ...sharedRelease, thumbnail: otherPackageThumbnail },
      targetPackage: { ...availablePackage, releases: [{ ...sharedRelease, thumbnail: otherPackageThumbnail }] },
    }))).toContainEqual(issueAt('custom', ['data', 'targetPackage', 'releases', 0, 'thumbnail', 'pathname']));
  });

  it('reads frozen source v4 bytes with a release-keyed thumbnail as the current projection', () => {
    // Frozen bytes of the source v4 writer (Index v5 package projections).
    const frozenV4ReleaseJson = '{"version":"1.0.0","availability":"available","displayName":"Publication fixture","summary":"A frozen Registry publication source","tags":["story"],"publishedAt":"2026-07-20T00:00:00.000Z","contentVersion":1,"counts":{"openingPresets":0,"dependencies":1,"conflicts":0,"worldbookEntries":1,"characterEntries":0,"regexEntries":0,"scriptEntries":0,"styles":0,"assets":1},"dependencies":{"daoyuan.core":">=5.2.0 <6.0.0"},"conflicts":{},"thumbnail":{"pathname":"packages/018f0000-0000-7000-8000-000000000001/releases/1.0.0/assets/eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee.webp","sha256":"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee","byteLength":512,"mediaType":"image/webp","width":64,"height":96,"blurDataURL":"data:image/webp;base64,AAAA"},"releaseDocument":{"pathname":"packages/018f0000-0000-7000-8000-000000000001/releases/1.0.0/release-document.json","sha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","byteLength":1024,"mediaType":"application/json"},"artifact":{"sha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc","byteLength":2048,"mediaType":"application/vnd.daoyuan.dymod+zip"}}';
    const frozenV4Json = `{"schemaVersion":4,"data":{"kind":"release_published","releasePublicationId":"018f0000-0000-7000-8000-000000000010","plannedReleaseId":"018f0000-0000-7000-8000-000000000011","package":{"packageRecordId":"018f0000-0000-7000-8000-000000000001","packageId":"dlc:daoyuan.publication","type":"dlc","publisher":null},"release":${frozenV4ReleaseJson},"targetPackage":{"packageId":"dlc:daoyuan.publication","type":"dlc","availability":"available","publisher":null,"releases":[${frozenV4ReleaseJson}]},"publisherAuthority":{"type":"dlc","publisher":null}}}`;
    const decoded = decodeFrozenBytes(registrySnapshotPublicationSourceCodec, frozenV4Json);

    expect(decoded).toEqual({ schemaVersion: 5, data: (JSON.parse(frozenV4Json) as { data: unknown }).data });
    if (decoded.data.kind !== 'release_published') throw new Error('Expected a published source');
    expect(decoded.data.release.thumbnail?.pathname)
      .toBe(`packages/${packageRecordId}/releases/1.0.0/assets/${sha('e')}.webp`);
  });

  it('round-trips script-bearing manifests in source v4 and later while historical sources remain EC 1', async () => {
    const manifest = await loadPublishedCardManifest('5.4.0');
    const source: RegistrySnapshotPublicationSourceDataV5 = { kind: 'card_manifests_changed', cardManifests: [manifest] };
    const encoded = registrySnapshotPublicationSourceCodec.encode(source);

    expect(registrySnapshotPublicationSourceCodec.decode(encoded)).toEqual({ schemaVersion: 5, data: source });
    expect(registrySnapshotPublicationSourceCodec.decode({ schemaVersion: 4, data: source })).toEqual(encoded);
    for (const schemaVersion of [1, 2, 3]) {
      expect(rejectionIssues(() => registrySnapshotPublicationSourceCodec.decode({ schemaVersion, data: source })))
        .toContainEqual(issueAt('custom', ['data', 'cardManifests', 0]));
    }
  });

  it('encodes every current one-mutation source projection', () => {
    const sources: RegistrySnapshotPublicationSourceDataV5[] = [
      { kind: 'card_manifests_changed', cardManifests: [] },
      {
        kind: 'release_yanked',
        packageId,
        version: '1.0.0',
        releaseId,
        availabilityRevision: 1,
        availabilityUpdatedAt: '2026-07-20T01:00:00.000Z',
      },
      {
        kind: 'release_restored',
        packageId,
        version: '1.0.0',
        releaseId,
        availabilityRevision: 2,
        availabilityUpdatedAt: '2026-07-20T02:00:00.000Z',
        artifactPathname,
      },
      {
        kind: 'package_withdrawn',
        packageRecordId,
        availabilityRevision: 1,
        availabilityUpdatedAt: '2026-07-20T01:00:00.000Z',
        package: withdrawnPackage,
      },
      {
        kind: 'package_restored',
        packageRecordId,
        availabilityRevision: 2,
        availabilityUpdatedAt: '2026-07-20T02:00:00.000Z',
        package: { ...availablePackage, releases: [...availablePackage.releases] },
      },
      {
        kind: 'publisher_profile_changed',
        publisherId,
        publicProjectionRevision: 1,
        publicProjectionChangedAt: '2026-07-20T03:00:00.000Z',
        publisher,
      },
      {
        kind: 'snapshot_renewal',
        indexIdentity: { sha256: sha('d'), byteLength: 4_096 },
      },
    ];

    expect(sources.map((source) => (
      registrySnapshotPublicationSourceCodec.encode(source).data.kind
    ))).toEqual(sources.map(({ kind }) => kind));
  });

  it('strips root/data additions and keeps nested frozen identities strict', () => {
    expect(registrySnapshotPublicationSourceCodec.decode({
      schemaVersion: 5,
      additiveEnvelopeField: true,
      data: { ...releasePublished, additiveMutationField: true },
    })).toEqual({ schemaVersion: 5, data: releasePublished });

    expect(rejectionIssues(() => registrySnapshotPublicationSourceCodec.decode({
      schemaVersion: 5,
      data: {
        ...releasePublished,
        package: { ...releasePublished.package, additivePackageField: true },
      },
    }))).toContainEqual(expect.objectContaining({
      code: 'unrecognized_keys', path: ['data', 'package'], keys: ['additivePackageField'],
    }));
    const { plannedReleaseId: _plannedReleaseId, ...withoutPlannedRelease } = releasePublished;
    expect(rejectionIssues(() => registrySnapshotPublicationSourceCodec.decode({
      schemaVersion: 5,
      data: withoutPlannedRelease,
    }))).toContainEqual(issueAt('invalid_type', ['data', 'plannedReleaseId']));
  });

  it('checks the raw canonical budget before stripping an additive field', () => {
    const overBudgetData = {
      kind: 'snapshot_renewal' as const,
      indexIdentity: { sha256: sha('d'), byteLength: 4_096 },
      additiveMutationField: 'x'.repeat(
        REGISTRY_SNAPSHOT_PUBLICATION_SOURCE_MAX_CANONICAL_BYTES,
      ),
    };

    // The same additive field under budget is stripped, so size alone rejects it.
    expect(registrySnapshotPublicationSourceCodec.decode({
      schemaVersion: 5,
      data: { ...overBudgetData, additiveMutationField: 'x' },
    }).data).toEqual({ kind: overBudgetData.kind, indexIdentity: overBudgetData.indexIdentity });
    expect(rejectionIssues(() => registrySnapshotPublicationSourceCodec.decode({
      schemaVersion: 5,
      data: overBudgetData,
    }))).toContainEqual(issueAt('custom', []));
    expect(rejectionIssues(() => registrySnapshotPublicationSourceCodec.encode(overBudgetData)))
      .toEqual([issueAt('custom', ['data'])]);
  });

  it('fails closed on an unknown future source version', () => {
    expect(rejectionIssues(() => registrySnapshotPublicationSourceCodec.decode({
      schemaVersion: 6,
      data: releasePublished,
    }))).toContainEqual(expect.objectContaining({ code: 'invalid_value', path: ['schemaVersion'], values: [5] }));
  });

  it('rejects non-available publication and escaped release locator identities', () => {
    const yankedRelease = {
      ...release,
      availability: 'yanked',
      artifact: {
        sha256: release.artifact.sha256,
        byteLength: release.artifact.byteLength,
        mediaType: release.artifact.mediaType,
      },
    } as const;
    expect(rejectionIssues(() => encodeInvalidSource({
      ...releasePublished,
      release: { ...release, availability: 'yanked' },
    }))).toContainEqual(issueAt('custom', ['data', 'release', 'availability']));
    expect(rejectionIssues(() => encodeInvalidSource({
      ...releasePublished,
      release: yankedRelease,
      targetPackage: {
        ...availablePackage,
        releases: [yankedRelease],
      },
    }))).toEqual([issueAt('custom', ['data', 'release', 'availability'])]);
    const escapedRelease = {
      ...release,
      releaseDocument: {
        ...release.releaseDocument,
        pathname: 'packages/018f0000-0000-7000-8000-000000000002/releases/1.0.0/release-document.json',
      },
    };
    expect(rejectionIssues(() => encodeInvalidSource({
      ...releasePublished,
      release: escapedRelease,
      targetPackage: { ...availablePackage, releases: [escapedRelease] },
    }))).toEqual([issueAt('custom', ['data', 'package', 'releases', 0])]);
  });

  it('requires a complete current release target and current publisher provenance', () => {
    const { targetPackage: _targetPackage, ...withoutTarget } = releasePublished;
    expect(rejectionIssues(() => encodeInvalidSource(withoutTarget)))
      .toContainEqual(issueAt('invalid_type', ['data', 'targetPackage']));
    const { publisherAuthority: _publisherAuthority, ...withoutAuthority } = releasePublished;
    expect(rejectionIssues(() => encodeInvalidSource(withoutAuthority)))
      .toContainEqual(issueAt('invalid_type', ['data', 'publisherAuthority']));
    expect(rejectionIssues(() => encodeInvalidSource({
      ...releasePublished,
      targetPackage: {
        ...availablePackage,
        releases: [{ ...release, summary: 'A different frozen target release' }],
      },
    }))).toEqual([issueAt('custom', ['data', 'targetPackage'])]);
    expect(rejectionIssues(() => encodeInvalidSource({
      ...releasePublished,
      targetPackage: {
        ...availablePackage,
        packageId: `mod:${publisherId}.another_package`,
      },
    }))).toEqual([issueAt('custom', ['data', 'targetPackage'])]);
    expect(rejectionIssues(() => encodeInvalidSource({
      ...releasePublished,
      publisherAuthority: {
        ...publisherAuthority,
        publisher: {
          ...publisherAuthority.publisher,
          publisherId: `pub_v1_${'b'.repeat(32)}`,
        },
      },
    }))).toEqual([issueAt('custom', ['data', 'publisherAuthority'])]);
    expect(rejectionIssues(() => encodeInvalidSource({
      ...releasePublished,
      publisherAuthority: { type: 'dlc', publisher: null },
    }))).toEqual([issueAt('custom', ['data', 'publisherAuthority'])]);
  });

  it('rejects invalid availability, restore locator, package, and publisher facts', () => {
    expect(rejectionIssues(() => encodeInvalidSource({
      kind: 'release_yanked',
      packageId,
      version: '1.0.0',
      releaseId,
      availabilityRevision: 0,
      availabilityUpdatedAt: '2026-07-20T01:00:00.000Z',
    }))).toContainEqual(issueAt('too_small', ['data', 'availabilityRevision']));
    expect(rejectionIssues(() => encodeInvalidSource({
      kind: 'release_restored',
      packageId,
      version: '2.0.0',
      releaseId,
      availabilityRevision: 2,
      availabilityUpdatedAt: '2026-07-20T02:00:00.000Z',
      artifactPathname,
    }))).toEqual([issueAt('custom', ['data', 'artifactPathname'])]);
    expect(rejectionIssues(() => encodeInvalidSource({
      kind: 'package_restored',
      packageRecordId: '018f0000-0000-7000-8000-000000000002',
      availabilityRevision: 2,
      availabilityUpdatedAt: '2026-07-20T02:00:00.000Z',
      package: { ...availablePackage, releases: [...availablePackage.releases] },
    }))).toEqual([issueAt('custom', ['data', 'package', 'releases', 0])]);
    expect(rejectionIssues(() => encodeInvalidSource({
      kind: 'package_withdrawn',
      packageRecordId,
      availabilityRevision: 2,
      availabilityUpdatedAt: '2026-07-20T02:00:00.000Z',
      package: withdrawnPackage,
    }))).toEqual([issueAt('custom', ['data', 'availabilityRevision'])]);
    expect(rejectionIssues(() => encodeInvalidSource({
      kind: 'publisher_profile_changed',
      publisherId: `pub_v1_${'b'.repeat(32)}`,
      publisher,
      publicProjectionRevision: 1,
      publicProjectionChangedAt: '2026-07-20T03:00:00.000Z',
    }))).toEqual([issueAt('custom', ['data', 'publisher', 'publisherId'])]);
  });

  it('rejects a batch because one Envelope always carries exactly one mutation', () => {
    const renewal = registrySnapshotPublicationSourceCodec.encode({
      kind: 'snapshot_renewal',
      indexIdentity: { sha256: sha('d'), byteLength: 4_096 },
    });
    expect(rejectionIssues(() => registrySnapshotPublicationSourceCodec.decode({
      schemaVersion: 5,
      data: [releasePublished, renewal.data],
    }))).toContainEqual(expect.objectContaining({ code: 'invalid_type', path: ['data'], expected: 'object' }));
  });

  it('rejects over-budget canonical source bytes on encode and decode', () => {
    const releaseCount = 256;
    const dependencySegment = '道'.repeat(Math.ceil(
      REGISTRY_SNAPSHOT_PUBLICATION_SOURCE_MAX_CANONICAL_BYTES
      / releaseCount
      / 3,
    ));
    const oversizedSource = {
      kind: 'package_withdrawn',
      packageRecordId,
      availabilityRevision: 1,
      availabilityUpdatedAt: '2026-07-20T04:00:00.000Z',
      package: {
        ...withdrawnPackage,
        releases: Array.from({ length: releaseCount }, (_, index) => ({
          ...withdrawnPackage.releases[0]!,
          version: `1.0.${releaseCount - index}`,
          dependencies: { [`daoyuan.${dependencySegment}${index}`]: '*' },
        })),
      },
    } satisfies RegistrySnapshotPublicationSourceDataV5;

    // Every other fact is valid, so the custom issue is the byte budget.
    expect(rejectionIssues(() => registrySnapshotPublicationSourceCodec.encode(
      oversizedSource,
    ))).toEqual([issueAt('custom', ['data'])]);
    expect(rejectionIssues(() => registrySnapshotPublicationSourceCodec.decode({
      schemaVersion: 5,
      data: oversizedSource,
    }))).toContainEqual(issueAt('custom', []));
  });

});
