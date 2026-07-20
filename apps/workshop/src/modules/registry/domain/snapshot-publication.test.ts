import { describe, expect, it } from 'vitest';

import {
  registrySnapshotPublicationSourceCodec,
  type RegistrySnapshotPublicationSourceDataV1,
} from './snapshot-publication';

const sha = (character: string) => character.repeat(64);
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageRecordId = '018f0000-0000-7000-8000-000000000001';
const releasePublicationId = '018f0000-0000-7000-8000-000000000010';
const plannedReleaseId = '018f0000-0000-7000-8000-000000000011';
const releaseId = '018f0000-0000-7000-8000-000000000012';
const packageId = `mod:${publisherId}.publication_fixture`;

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
  releaseDocument: {
    pathname: `packages/${packageRecordId}/releases/1.0.0/release-document.json`,
    sha256: sha('b'),
    byteLength: 1_024,
    mediaType: 'application/json',
  },
  artifact: {
    pathname: `packages/${packageRecordId}/releases/1.0.0/artifact.dymod`,
    sha256: sha('c'),
    byteLength: 2_048,
    mediaType: 'application/vnd.daoyuan.dymod+zip',
  },
} as const;

const availablePackage = {
  packageId,
  type: 'mod',
  availability: 'available',
  publisher,
  releases: [release],
} as const;

const releasePublished = {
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
} as const;

describe('RegistrySnapshot publication source envelope v1', () => {
  it('writes only the current version and freezes publication ledger identity', () => {
    const encoded = registrySnapshotPublicationSourceCodec.encode(releasePublished);

    expect(encoded.schemaVersion).toBe(1);
    expect(encoded.data).toMatchObject({ releasePublicationId, plannedReleaseId });
    expect(registrySnapshotPublicationSourceCodec.decode(encoded)).toEqual(encoded);
  });

  it('encodes every current one-mutation source projection', () => {
    const sources: RegistrySnapshotPublicationSourceDataV1[] = [
      { kind: 'card_manifests_changed', cardManifests: [] },
      {
        kind: 'release_yanked',
        packageId,
        version: '1.0.0',
        releaseId,
        availabilityRevision: 1,
      },
      {
        kind: 'release_restored',
        packageId,
        version: '1.0.0',
        releaseId,
        availabilityRevision: 2,
        artifactPathname: release.artifact.pathname,
      },
      { kind: 'package_withdrawn', packageRecordId, packageId },
      {
        kind: 'package_restored',
        packageRecordId,
        package: { ...availablePackage, releases: [...availablePackage.releases] },
      },
      { kind: 'publisher_profile_changed', publisherId, publisher },
      {
        kind: 'snapshot_renewal',
        indexIdentity: { sha256: sha('d'), byteLength: 4_096 },
      },
    ];

    expect(sources.map((source) => (
      registrySnapshotPublicationSourceCodec.encode(source).data.kind
    ))).toEqual(sources.map(({ kind }) => kind));
  });

  it('strips root/data additions, keeps nested frozen identities strict, and rejects futures', () => {
    expect(registrySnapshotPublicationSourceCodec.decode({
      schemaVersion: 1,
      additiveEnvelopeField: true,
      data: { ...releasePublished, additiveMutationField: true },
    })).toEqual({ schemaVersion: 1, data: releasePublished });

    expect(() => registrySnapshotPublicationSourceCodec.decode({
      schemaVersion: 1,
      data: {
        ...releasePublished,
        package: { ...releasePublished.package, additivePackageField: true },
      },
    })).toThrow();
    expect(() => registrySnapshotPublicationSourceCodec.decode({
      schemaVersion: 2,
      data: releasePublished,
    })).toThrow();
    expect(() => registrySnapshotPublicationSourceCodec.decode({
      schemaVersion: 1,
      data: { ...releasePublished, plannedReleaseId: undefined },
    })).toThrow();
  });

  it('rejects non-available publication and escaped release locator identities', () => {
    expect(() => registrySnapshotPublicationSourceCodec.encode({
      ...releasePublished,
      release: { ...release, availability: 'yanked' },
    })).toThrow();
    expect(() => registrySnapshotPublicationSourceCodec.encode({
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

  it('rejects invalid availability, restore locator, package, and publisher facts', () => {
    expect(() => registrySnapshotPublicationSourceCodec.encode({
      kind: 'release_yanked',
      packageId,
      version: '1.0.0',
      releaseId,
      availabilityRevision: 0,
    })).toThrow();
    expect(() => registrySnapshotPublicationSourceCodec.encode({
      kind: 'release_restored',
      packageId,
      version: '2.0.0',
      releaseId,
      availabilityRevision: 2,
      artifactPathname: release.artifact.pathname,
    })).toThrow();
    expect(() => registrySnapshotPublicationSourceCodec.encode({
      kind: 'package_restored',
      packageRecordId: '018f0000-0000-7000-8000-000000000002',
      package: { ...availablePackage, releases: [...availablePackage.releases] },
    })).toThrow();
    expect(() => registrySnapshotPublicationSourceCodec.encode({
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
      schemaVersion: 1,
      data: [releasePublished, renewal.data],
    })).toThrow();
  });
});
