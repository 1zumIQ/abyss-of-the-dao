import { describe, expect, it } from 'vitest';

import {
  registryReleasePublishedMutationSchemaV3,
  registrySnapshotPublicationSourceCodec,
  type RegistrySnapshotPublicationSourceDataV3,
} from './snapshot-publication';
import {
  registryAvailablePackageSchemaV1,
  registryAvailablePackageSchemaV3,
  registryWithdrawnPackageSchemaV1,
} from './snapshot-index';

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

const release = {
  version: '1.0.0',
  availability: 'available',
  displayName: 'Publication fixture',
  summary: 'A frozen Registry publication source',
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
    mediaType: 'application/vnd.daoyuan.dymod+zip',
  },
} as const;

const legacyRelease = {
  version: release.version,
  availability: release.availability,
  displayName: release.displayName,
  summary: release.summary,
  publishedAt: release.publishedAt,
  counts: release.counts,
  dependencies: release.dependencies,
  conflicts: release.conflicts,
  releaseDocument: release.releaseDocument,
  artifact: { ...release.artifact, pathname: artifactPathname },
} as const;

const availablePackage = registryAvailablePackageSchemaV3.parse({
  packageId,
  type: 'mod',
  availability: 'available',
  publisher,
  releases: [release],
});

const legacyAvailablePackage = registryAvailablePackageSchemaV1.parse({
  packageId,
  type: 'mod',
  availability: 'available',
  publisher,
  releases: [legacyRelease],
});

const withdrawnPackage = registryWithdrawnPackageSchemaV1.parse({
  packageId,
  availability: 'withdrawn',
  releases: [{
    version: release.version,
    artifact: { sha256: release.artifact.sha256 },
    dependencies: release.dependencies,
    conflicts: release.conflicts,
  }],
});

const legacyReleasePublished = {
  kind: 'release_published',
  releasePublicationId,
  plannedReleaseId,
  package: {
    packageRecordId,
    packageId,
    type: 'mod',
    publisher,
  },
  release: legacyRelease,
} as const;

const publisherAuthority = {
  type: 'mod',
  publisher: {
    publisherId,
    publicProjectionRevision: 3,
    publicProjectionChangedAt: '2026-07-20T00:30:00.000Z',
  },
} as const;

const releasePublished = registryReleasePublishedMutationSchemaV3.parse({
  ...legacyReleasePublished,
  release,
  targetPackage: availablePackage,
  publisherAuthority,
});

const encodeInvalidSource = (input: unknown) => (
  registrySnapshotPublicationSourceCodec.encode(
    input as RegistrySnapshotPublicationSourceDataV3,
  )
);

describe('RegistrySnapshot publication source envelope', () => {
  it('writes only the current version and freezes publication ledger identity', () => {
    const encoded = registrySnapshotPublicationSourceCodec.encode(releasePublished);

    expect(encoded.schemaVersion).toBe(3);
    expect(encoded.data).toMatchObject({ releasePublicationId, plannedReleaseId });
    expect(registrySnapshotPublicationSourceCodec.decode(encoded)).toEqual(encoded);
  });

  it('reads historical V1 release publications with explicit provenance', () => {
    expect(registrySnapshotPublicationSourceCodec.decode({
      schemaVersion: 1,
      data: legacyReleasePublished,
    })).toEqual({
      schemaVersion: 3,
      data: {
        sourceSchemaVersion: 1,
        ...legacyReleasePublished,
      },
    });
    expect(() => encodeInvalidSource({
      sourceSchemaVersion: 1,
      ...legacyReleasePublished,
    })).toThrow();
  });

  it('encodes every current one-mutation source projection', () => {
    const sources: RegistrySnapshotPublicationSourceDataV3[] = [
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
      schemaVersion: 3,
      additiveEnvelopeField: true,
      data: { ...releasePublished, additiveMutationField: true },
    })).toEqual({ schemaVersion: 3, data: releasePublished });

    expect(() => registrySnapshotPublicationSourceCodec.decode({
      schemaVersion: 3,
      data: {
        ...releasePublished,
        package: { ...releasePublished.package, additivePackageField: true },
      },
    })).toThrow();
    expect(() => registrySnapshotPublicationSourceCodec.decode({
      schemaVersion: 3,
      data: { ...releasePublished, plannedReleaseId: undefined },
    })).toThrow();
  });

  it('fails closed on an unknown future source version', () => {
    expect(() => registrySnapshotPublicationSourceCodec.decode({
      schemaVersion: 4,
      data: releasePublished,
    })).toThrow();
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
    expect(() => encodeInvalidSource({
      ...releasePublished,
      release: { ...release, availability: 'yanked' },
    })).toThrow();
    expect(() => encodeInvalidSource({
      ...releasePublished,
      release: yankedRelease,
      targetPackage: {
        ...availablePackage,
        releases: [yankedRelease],
      },
    })).toThrow();
    expect(() => encodeInvalidSource({
      ...releasePublished,
      release: {
        ...release,
        releaseDocument: {
          ...release.releaseDocument,
          pathname: 'packages/018f0000-0000-7000-8000-000000000002/releases/1.0.0/release-document.json',
        },
      },
    })).toThrow();
  });

  it('requires a complete V2 release target and current publisher provenance', () => {
    expect(() => encodeInvalidSource({
      ...releasePublished,
      targetPackage: undefined,
    })).toThrow();
    expect(() => encodeInvalidSource({
      ...releasePublished,
      publisherAuthority: undefined,
    })).toThrow();
    expect(() => encodeInvalidSource({
      ...releasePublished,
      targetPackage: {
        ...availablePackage,
        releases: [{ ...release, summary: 'A different frozen target release' }],
      },
    })).toThrow();
    expect(() => encodeInvalidSource({
      ...releasePublished,
      targetPackage: {
        ...availablePackage,
        packageId: `mod:${publisherId}.another_package`,
      },
    })).toThrow();
    expect(() => encodeInvalidSource({
      ...releasePublished,
      publisherAuthority: {
        ...publisherAuthority,
        publisher: {
          ...publisherAuthority.publisher,
          publisherId: `pub_v1_${'b'.repeat(32)}`,
        },
      },
    })).toThrow();
    expect(() => encodeInvalidSource({
      ...releasePublished,
      publisherAuthority: { type: 'dlc', publisher: null },
    })).toThrow();
  });

  it('rejects invalid availability, restore locator, package, and publisher facts', () => {
    expect(() => encodeInvalidSource({
      kind: 'release_yanked',
      packageId,
      version: '1.0.0',
      releaseId,
      availabilityRevision: 0,
    })).toThrow();
    expect(() => encodeInvalidSource({
      kind: 'release_restored',
      packageId,
      version: '2.0.0',
      releaseId,
      availabilityRevision: 2,
      artifactPathname,
    })).toThrow();
    expect(() => encodeInvalidSource({
      kind: 'package_restored',
      packageRecordId: '018f0000-0000-7000-8000-000000000002',
      availabilityRevision: 2,
      availabilityUpdatedAt: '2026-07-20T02:00:00.000Z',
      package: { ...availablePackage, releases: [...availablePackage.releases] },
    })).toThrow();
    expect(() => encodeInvalidSource({
      kind: 'package_withdrawn',
      packageRecordId,
      availabilityRevision: 2,
      availabilityUpdatedAt: '2026-07-20T02:00:00.000Z',
      package: withdrawnPackage,
    })).toThrow();
    expect(() => encodeInvalidSource({
      kind: 'publisher_profile_changed',
      publisherId: `pub_v1_${'b'.repeat(32)}`,
      publisher,
    })).toThrow();
  });

  it('rejects a batch because one Envelope always carries exactly one mutation', () => {
    const renewal = registrySnapshotPublicationSourceCodec.encode({
      kind: 'snapshot_renewal',
      indexIdentity: { sha256: sha('d'), byteLength: 4_096 },
    });
    expect(() => registrySnapshotPublicationSourceCodec.decode({
      schemaVersion: 3,
      data: [releasePublished, renewal.data],
    })).toThrow();
  });

  it('reads historical V1 package transitions without inventing target facts', () => {
    expect(registrySnapshotPublicationSourceCodec.decode({
      schemaVersion: 1,
      data: { kind: 'package_withdrawn', packageRecordId, packageId },
    })).toEqual({
      schemaVersion: 3,
      data: {
        sourceSchemaVersion: 1,
        kind: 'package_withdrawn',
        packageRecordId,
        packageId,
        availabilityRevision: null,
        availabilityUpdatedAt: null,
      },
    });

    expect(registrySnapshotPublicationSourceCodec.decode({
      schemaVersion: 1,
      data: {
        kind: 'package_restored',
        packageRecordId,
        package: legacyAvailablePackage,
      },
    })).toMatchObject({
      schemaVersion: 3,
      data: {
        sourceSchemaVersion: 1,
        availabilityRevision: null,
        availabilityUpdatedAt: null,
      },
    });
    expect(() => encodeInvalidSource({
      sourceSchemaVersion: 1,
      kind: 'package_withdrawn',
      packageRecordId,
      packageId,
      availabilityRevision: null,
      availabilityUpdatedAt: null,
    })).toThrow();
  });
});
