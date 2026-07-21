import { brotliDecompressSync } from 'node:zlib';

import { loadPublishedCardManifest } from '@daoyuan/catalog-data/workshop-card-manifests';
import semver from 'semver';
import { describe, expect, it } from 'vitest';

import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  RegistryIndexSchemaVersion,
  decodeRegistryIndexWire,
  encodeRegistryCanonicalJson,
  registryIndexWireSchemaV1,
  registrySnapshotPublicationSourceCodec,
  verifyRegistryCanonicalWireBytes,
} from '@/modules/registry/domain';
import {
  RegistryIndexCompositionError,
  composeRegistryBootstrapBaseV1,
  composeRegistryIndexPublicationV1,
  type RegistryIndexCompositionBaseV1,
} from './index-composer';

const sha = (character: string) => character.repeat(64);
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const secondPublisherId = `pub_v1_${'b'.repeat(32)}`;
const missingPublisherId = `pub_v1_${'c'.repeat(32)}`;
const packageId = `mod:${publisherId}.composer_fixture`;
const packageRecordId = '018f0000-0000-7000-8000-000000000001';
const secondRecordId = '018f0000-0000-7000-8000-000000000002';
const thirdRecordId = '018f0000-0000-7000-8000-000000000003';
const releasePublicationId = '018f0000-0000-7000-8000-000000000010';
const plannedReleaseId = '018f0000-0000-7000-8000-000000000011';
const releaseId = '018f0000-0000-7000-8000-000000000012';

function release(
  version: string,
  options: Readonly<{
    recordId?: string;
    availability?: 'available' | 'yanked';
    hashCharacter?: string;
  }> = {},
) {
  const recordId = options.recordId ?? packageRecordId;
  const hashCharacter = options.hashCharacter ?? 'b';
  const common = {
    version,
    displayName: `Composer fixture ${version}`,
    summary: 'A deterministic Registry Index composer fixture',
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
      pathname: `packages/${recordId}/releases/${version}/release-document.json`,
      sha256: sha(hashCharacter),
      byteLength: 1_024,
      mediaType: 'application/json',
    },
    artifact: {
      sha256: sha(hashCharacter === 'f' ? 'e' : 'f'),
      byteLength: 2_048,
      mediaType: 'application/vnd.daoyuan.dymod+zip',
    },
  } as const;
  return options.availability === 'yanked'
    ? { ...common, availability: 'yanked' as const }
    : {
        ...common,
        availability: 'available' as const,
        artifact: {
          ...common.artifact,
          pathname: `packages/${recordId}/releases/${version}/artifact.dymod`,
        },
      };
}

function publisher(
  id = publisherId,
  displayName = 'Composer publisher',
) {
  return {
    publisherId: id,
    currentDisplayName: displayName,
    currentAvatarUrl: null,
  } as const;
}

function modPackage(input: Readonly<{
  id?: string;
  publisherId?: string;
  publisherDisplayName?: string;
  recordId?: string;
  versions?: readonly string[];
  availability?: 'available' | 'yanked';
}>) {
  const recordId = input.recordId ?? packageRecordId;
  const owner = input.publisherId ?? publisherId;
  return {
    packageId: input.id ?? packageId,
    type: 'mod',
    availability: 'available',
    publisher: publisher(owner, input.publisherDisplayName),
    releases: (input.versions ?? ['1.0.0']).map((version) => release(version, {
      recordId,
      availability: input.availability,
    })),
  } as const;
}

function dlcPackage(recordId = secondRecordId) {
  return {
    packageId: 'dlc:daoyuan.bootstrap_fixture',
    type: 'dlc',
    availability: 'available',
    publisher: null,
    releases: [release('1.0.0', { recordId })],
  } as const;
}

function withdrawnPackage(available = modPackage({})) {
  return {
    packageId: available.packageId,
    availability: 'withdrawn',
    releases: available.releases.map((candidate) => ({
      version: candidate.version,
      artifact: { sha256: candidate.artifact.sha256 },
      dependencies: candidate.dependencies,
      conflicts: candidate.conflicts,
    })),
  } as const;
}

function releasePublishedSource(
  version: string,
  options: Readonly<{
    recordId?: string;
    publisherDisplayName?: string;
  }> = {},
) {
  return registrySnapshotPublicationSourceCodec.encode({
    kind: 'release_published',
    releasePublicationId,
    plannedReleaseId,
    package: {
      packageRecordId: options.recordId ?? packageRecordId,
      packageId,
      type: 'mod',
      publisher: publisher(publisherId, options.publisherDisplayName),
    },
    release: release(version, { recordId: options.recordId }),
  });
}

function expectedReleaseExecution(
  version: string,
  recordId = packageRecordId,
) {
  return { releasePublicationId, plannedReleaseId, packageRecordId: recordId, version };
}

async function verifiedIndex(
  packages: readonly unknown[],
  cardManifests: readonly unknown[] = [],
) {
  const index = {
    schemaVersion: RegistryIndexSchemaVersion,
    cardManifests: [...cardManifests].sort((left, right) => semver.compare(
      (left as { coreVersion: string }).coreVersion,
      (right as { coreVersion: string }).coreVersion,
    )),
    packages: [...packages].sort((left, right) => (
      (left as { packageId: string }).packageId.localeCompare(
        (right as { packageId: string }).packageId,
      )
    )),
  };
  const canonical = encodeRegistryCanonicalJson(registryIndexWireSchemaV1, index);
  return verifyRegistryCanonicalWireBytes({
    lineage: 'registry-index',
    bytes: canonical.bytes,
    maxCanonicalByteLength: REGISTRY_INDEX_MAX_CANONICAL_BYTES,
    decode: decodeRegistryIndexWire,
  });
}

async function previousBase(
  packages: readonly unknown[],
  cardManifests: readonly unknown[] = [],
) {
  return {
    kind: 'previous',
    verifiedIndex: await verifiedIndex(packages, cardManifests),
  } as const;
}

async function composeRelease(
  base: RegistryIndexCompositionBaseV1,
  version: string,
  options: Readonly<{
    recordId?: string;
    publisherDisplayName?: string;
  }> = {},
) {
  const recordId = options.recordId ?? packageRecordId;
  return composeRegistryIndexPublicationV1({
    base,
    sourceEnvelope: releasePublishedSource(version, options),
    expectedReleaseExecutionIdentity: expectedReleaseExecution(version, recordId),
  });
}

async function composeMutation(
  base: RegistryIndexCompositionBaseV1,
  source: Parameters<typeof registrySnapshotPublicationSourceCodec.encode>[0],
) {
  return composeRegistryIndexPublicationV1({
    base,
    sourceEnvelope: registrySnapshotPublicationSourceCodec.encode(source),
    expectedReleaseExecutionIdentity: null,
  });
}

describe('Registry Index publication composer v1', () => {
  it('builds one complete deterministic bootstrap base, then overlays the planned release', async () => {
    const [v51, v52] = await Promise.all([
      loadPublishedCardManifest('5.1.0'),
      loadPublishedCardManifest('5.2.0'),
    ]);
    const existingMod = modPackage({
      id: `mod:${secondPublisherId}.bootstrap_mod`,
      publisherId: secondPublisherId,
      recordId: thirdRecordId,
    });
    const bootstrapInput = {
      cardManifests: [v52, v51],
      packages: [existingMod, dlcPackage()],
    };

    const [bootstrap, retriedBootstrap] = await Promise.all([
      composeRegistryBootstrapBaseV1(bootstrapInput),
      composeRegistryBootstrapBaseV1(bootstrapInput),
    ]);
    expect(bootstrap.verifiedIndex.identity.sha256)
      .toBe(retriedBootstrap.verifiedIndex.identity.sha256);
    expect(bootstrap.verifiedIndex.identity.bytes)
      .toEqual(retriedBootstrap.verifiedIndex.identity.bytes);
    expect(bootstrap.verifiedIndex.wire.packages).toHaveLength(2);

    const result = await composeRelease(bootstrap, '1.0.0');
    expect(result.kind).toBe('release_published');
    if (result.kind === 'snapshot_renewal') throw new TypeError('Expected mutation');
    expect(result.verifiedIndex.wire.cardManifests.map(({ coreVersion }) => coreVersion))
      .toEqual(['5.1.0', '5.2.0']);
    expect(result.verifiedIndex.wire.packages.map(({ packageId: id }) => id)).toEqual([
      'dlc:daoyuan.bootstrap_fixture',
      packageId,
      `mod:${secondPublisherId}.bootstrap_mod`,
    ]);
    expect(Uint8Array.from(brotliDecompressSync(result.brotliBytes)))
      .toEqual(result.verifiedIndex.identity.bytes);
  });

  it('overlays the first release onto valid manifests without package history', async () => {
    const v51 = await loadPublishedCardManifest('5.1.0');
    const bootstrap = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51],
      packages: [],
    });

    expect(bootstrap.verifiedIndex.wire).toMatchObject({
      cardManifests: [{ coreVersion: '5.1.0' }],
      packages: [],
    });

    const firstRelease = await composeRelease(bootstrap, '1.0.0');
    expect(firstRelease.verifiedIndex.wire.packages.map(({ packageId: id }) => id))
      .toEqual([packageId]);
  });

  it('rejects a bootstrap with missing manifests or malformed package history', async () => {
    const v51 = await loadPublishedCardManifest('5.1.0');

    await expect(composeRegistryBootstrapBaseV1({
      cardManifests: [],
      packages: [],
    })).rejects.toMatchObject({ reason: 'bootstrap-catalog-invalid' });

    await expect(composeRegistryBootstrapBaseV1({
      cardManifests: [{ ...v51, coreVersion: 'not-semver' }],
      packages: [],
    })).rejects.toMatchObject({ reason: 'bootstrap-catalog-invalid' });

    await expect(composeRegistryBootstrapBaseV1({
      cardManifests: [v51],
      packages: [{ ...modPackage({}), packageId: 'not-a-package-id' }],
    })).rejects.toMatchObject({ reason: 'bootstrap-catalog-invalid' });
  });

  it('publishes only a new highest SemVer and preserves UTF-8 package order', async () => {
    const base = await previousBase([
      modPackage({ versions: ['3.0.0', '1.0.0'] }),
      modPackage({
        id: `mod:${secondPublisherId}.zeta_fixture`,
        publisherId: secondPublisherId,
        recordId: secondRecordId,
      }),
    ]);
    const result = await composeRelease(base, '4.0.0');

    expect(result.verifiedIndex.wire.packages.map(({ packageId: id }) => id)).toEqual([
      packageId,
      `mod:${secondPublisherId}.zeta_fixture`,
    ]);
    expect(result.verifiedIndex.wire.packages[0].releases.map(({ version }) => version))
      .toEqual(['4.0.0', '3.0.0', '1.0.0']);
  });

  it('cross-checks trusted release execution identity and rejects repeats/backfills', async () => {
    const base = await previousBase([modPackage({ versions: ['3.0.0', '1.0.0'] })]);
    await expect(composeRegistryIndexPublicationV1({
      base,
      sourceEnvelope: releasePublishedSource('4.0.0'),
      expectedReleaseExecutionIdentity: {
        ...expectedReleaseExecution('4.0.0'),
        plannedReleaseId: '018f0000-0000-7000-8000-000000000099',
      },
    })).rejects.toMatchObject({ reason: 'invalid-release-execution-identity' });
    await expect(composeRelease(base, '3.0.0'))
      .rejects.toMatchObject({ reason: 'release-version-already-published' });
    await expect(composeRelease(base, '2.0.0'))
      .rejects.toMatchObject({ reason: 'release-version-not-newer' });
  });

  it('rejects package-record reuse and publisher/profile changes hidden in publication', async () => {
    const otherPackage = modPackage({
      id: `mod:${secondPublisherId}.existing_fixture`,
      publisherId: secondPublisherId,
      recordId: packageRecordId,
    });
    await expect(composeRelease(await previousBase([otherPackage]), '1.0.0'))
      .rejects.toMatchObject({ reason: 'package-record-already-owned' });

    const sibling = modPackage({
      id: `mod:${publisherId}.sibling_fixture`,
      recordId: secondRecordId,
    });
    await expect(composeRelease(
      await previousBase([sibling]),
      '1.0.0',
      { publisherDisplayName: 'Changed publisher' },
    )).rejects.toMatchObject({ reason: 'release-package-identity-mismatch' });
  });

  it('fails closed for withdrawn targets, record mismatch, and privacy-safe errors', async () => {
    await expect(composeRelease(
      await previousBase([withdrawnPackage()]),
      '2.0.0',
    )).rejects.toMatchObject({ reason: 'release-package-withdrawn' });
    await expect(composeRelease(
      await previousBase([modPackage({})]),
      '2.0.0',
      { recordId: secondRecordId },
    )).rejects.toMatchObject({ reason: 'release-package-record-mismatch' });

    try {
      await composeRelease(await previousBase([modPackage({})]), '1.0.0');
      throw new TypeError('Expected composition failure');
    } catch (error) {
      expect(error).toBeInstanceOf(RegistryIndexCompositionError);
      if (!(error instanceof RegistryIndexCompositionError)) throw error;
      expect(error.message).not.toContain(packageId);
      expect(error.message).not.toContain('1.0.0');
      expect(error.message).not.toContain(publisherId);
    }
  });

  it('replaces the full CardManifest set deterministically and rejects global name conflicts', async () => {
    const [v51, v52] = await Promise.all([
      loadPublishedCardManifest('5.1.0'),
      loadPublishedCardManifest('5.2.0'),
    ]);
    const base = await previousBase([modPackage({})], [v51]);
    const result = await composeMutation(base, {
      kind: 'card_manifests_changed',
      cardManifests: [v52, v51],
    });
    expect(result.kind).toBe('card_manifests_changed');
    expect(result.verifiedIndex.wire.cardManifests.map(({ coreVersion }) => coreVersion))
      .toEqual(['5.1.0', '5.2.0']);

    await expect(composeMutation(base, {
      kind: 'card_manifests_changed',
      cardManifests: [{
        ...v51,
        source: { ...v51.source, formalName: v52.source.formalName },
      }, v52],
    })).rejects.toMatchObject({ reason: 'composed-index-invalid' });
  });

  it('yanks and restores one release in strict directions with canonical artifact discovery', async () => {
    const base = await previousBase([modPackage({})]);
    const yanked = await composeMutation(base, {
      kind: 'release_yanked',
      packageId,
      version: '1.0.0',
      releaseId,
      availabilityRevision: 1,
    });
    const yankedPackage = yanked.verifiedIndex.wire.packages[0];
    if (yankedPackage.availability !== 'available') throw new TypeError('Expected package');
    const yankedRelease = yankedPackage.releases[0];
    expect(yankedRelease.availability).toBe('yanked');
    expect(yankedRelease.artifact).not.toHaveProperty('pathname');
    await expect(composeMutation(
      { kind: 'previous', verifiedIndex: yanked.verifiedIndex },
      {
        kind: 'release_yanked',
        packageId,
        version: '1.0.0',
        releaseId,
        availabilityRevision: 2,
      },
    )).rejects.toMatchObject({ reason: 'release-availability-transition-invalid' });

    const restored = await composeMutation(
      { kind: 'previous', verifiedIndex: yanked.verifiedIndex },
      {
        kind: 'release_restored',
        packageId,
        version: '1.0.0',
        releaseId,
        availabilityRevision: 2,
        artifactPathname: `packages/${packageRecordId}/releases/1.0.0/artifact.dymod`,
      },
    );
    expect(restored.verifiedIndex.wire.packages[0].releases[0]).toMatchObject({
      availability: 'available',
      artifact: {
        pathname: `packages/${packageRecordId}/releases/1.0.0/artifact.dymod`,
      },
    });
    await expect(composeMutation(base, {
      kind: 'release_restored',
      packageId,
      version: '1.0.0',
      releaseId,
      availabilityRevision: 2,
      artifactPathname: `packages/${packageRecordId}/releases/1.0.0/artifact.dymod`,
    })).rejects.toMatchObject({ reason: 'release-availability-transition-invalid' });
  });

  it('rejects restoration when artifact locator belongs to another package record', async () => {
    const base = await previousBase([modPackage({ availability: 'yanked' })]);
    await expect(composeMutation(base, {
      kind: 'release_restored',
      packageId,
      version: '1.0.0',
      releaseId,
      availabilityRevision: 2,
      artifactPathname: `packages/${secondRecordId}/releases/1.0.0/artifact.dymod`,
    })).rejects.toMatchObject({ reason: 'restored-artifact-identity-mismatch' });
  });

  it('withdraws to a minimal tombstone and restores only the exact history', async () => {
    const original = modPackage({ versions: ['2.0.0', '1.0.0'] });
    const base = await previousBase([original]);
    const withdrawn = await composeMutation(base, {
      kind: 'package_withdrawn',
      packageRecordId,
      packageId,
    });
    const tombstone = withdrawn.verifiedIndex.wire.packages[0];
    expect(Object.keys(tombstone).sort()).toEqual(['availability', 'packageId', 'releases']);
    expect(tombstone.availability).toBe('withdrawn');

    const restored = await composeMutation(
      { kind: 'previous', verifiedIndex: withdrawn.verifiedIndex },
      { kind: 'package_restored', packageRecordId, package: original },
    );
    expect(restored.verifiedIndex.wire.packages[0]).toEqual(original);
    await expect(composeMutation(base, {
      kind: 'package_restored',
      packageRecordId,
      package: original,
    })).rejects.toMatchObject({ reason: 'package-availability-transition-invalid' });

    const changedHistory = {
      ...original,
      releases: [{
        ...original.releases[0],
        dependencies: { 'daoyuan.core': '>=5.1.0 <6.0.0' },
      }, original.releases[1]],
    };
    await expect(composeMutation(
      { kind: 'previous', verifiedIndex: withdrawn.verifiedIndex },
      { kind: 'package_restored', packageRecordId, package: changedHistory },
    )).rejects.toMatchObject({ reason: 'restored-package-history-mismatch' });
  });

  it('updates every current package for one publisher and requires at least one match', async () => {
    const siblingId = `mod:${publisherId}.sibling_fixture`;
    const base = await previousBase([
      modPackage({}),
      modPackage({ id: siblingId, recordId: secondRecordId }),
      modPackage({
        id: `mod:${secondPublisherId}.other_fixture`,
        publisherId: secondPublisherId,
        recordId: thirdRecordId,
      }),
    ]);
    const changedPublisher = publisher(publisherId, 'Renamed publisher');
    const result = await composeMutation(base, {
      kind: 'publisher_profile_changed',
      publisherId,
      publisher: changedPublisher,
    });
    const matchingDisplayNames = result.verifiedIndex.wire.packages.flatMap((pkg) => (
      pkg.availability === 'available'
      && pkg.type === 'mod'
      && pkg.publisher.publisherId === publisherId
        ? [pkg.publisher.currentDisplayName]
        : []
    ));
    expect(matchingDisplayNames).toEqual(['Renamed publisher', 'Renamed publisher']);

    await expect(composeMutation(base, {
      kind: 'publisher_profile_changed',
      publisherId: missingPublisherId,
      publisher: publisher(missingPublisherId, 'Missing publisher'),
    })).rejects.toMatchObject({ reason: 'publisher-profile-not-found' });
  });

  it('renews by re-verifying raw bytes and returning a defensive copy', async () => {
    const previous = await verifiedIndex([modPackage({})]);
    const source = {
      kind: 'snapshot_renewal',
      indexIdentity: {
        sha256: previous.identity.sha256,
        byteLength: previous.identity.byteLength,
      },
    } as const;
    const result = await composeMutation(
      { kind: 'previous', verifiedIndex: previous },
      source,
    );

    expect(result.kind).toBe('snapshot_renewal');
    expect(result.verifiedIndex).not.toBe(previous);
    expect(result.verifiedIndex.wire).not.toBe(previous.wire);
    expect(result.verifiedIndex.identity.bytes).not.toBe(previous.identity.bytes);
    expect(result.verifiedIndex.identity).toEqual(previous.identity);

    const tamperedBytes = Uint8Array.from(previous.identity.bytes);
    tamperedBytes[tamperedBytes.length - 1] ^= 1;
    await expect(composeMutation(
      {
        kind: 'previous',
        verifiedIndex: {
          ...previous,
          identity: { ...previous.identity, bytes: tamperedBytes },
        },
      },
      source,
    )).rejects.toMatchObject({ reason: 'renewal-index-invalid' });
  });

  it('rejects a pre-compression structural budget overflow', async () => {
    const versions = Array.from(
      { length: 256 },
      (_, index) => `${256 - index}.0.0`,
    );
    const base = await previousBase([modPackage({ versions })]);
    await expect(composeRelease(base, '257.0.0'))
      .rejects.toMatchObject({ reason: 'composed-index-budget-exceeded' });
  });

  it('does not allow non-publication mutations to use a bootstrap base', async () => {
    const v52 = await loadPublishedCardManifest('5.2.0');
    const bootstrap = await composeRegistryBootstrapBaseV1({
      cardManifests: [v52],
      packages: [modPackage({})],
    });
    await expect(composeMutation(bootstrap, {
      kind: 'package_withdrawn',
      packageRecordId,
      packageId,
    })).rejects.toMatchObject({ reason: 'bootstrap-only-supports-release-published' });
  });

  it('allows an official CardManifest mutation to establish the first Index', async () => {
    const v51 = await loadPublishedCardManifest('5.1.0');
    const v52 = await loadPublishedCardManifest('5.2.0');
    const bootstrap = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51],
      packages: [],
    });

    const composed = await composeMutation(bootstrap, {
      kind: 'card_manifests_changed',
      cardManifests: [v51, v52],
    });

    expect(composed.kind).toBe('card_manifests_changed');
    expect(composed.verifiedIndex.wire.packages).toEqual([]);
    expect(composed.verifiedIndex.wire.cardManifests.map(({ coreVersion }) => (
      coreVersion
    ))).toEqual(['5.1.0', '5.2.0']);
  });
});
