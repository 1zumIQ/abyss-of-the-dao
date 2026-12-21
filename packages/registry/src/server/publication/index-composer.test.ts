import {
  registryIndexWireSchemaV2,
  decodeRegistryIndexWire,
  encodeRegistryIndexWire,
  encodeRegistryIndexWireAt,
  registryIndexWireSchemaV1,
  RegistryIndexSchemaVersion,
  type RegistryAvailablePackageV6,
  type RegistryIndex,
  encodeRegistryCanonicalJson,
  identifyRegistryCanonicalJson,
  identifyRegistryIndex,
  verifyRegistryIndexCanonicalBytes,
} from '@daoyuan/domain/registry/snapshot';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import { injectionId } from '@daoyuan/content/workshop-identity';

import { loadPublishedCardCoreSnapshot, loadPublishedCardManifest } from '@daoyuan/card-data/manifests';
import semver from 'semver';
import { describe, expect, it, vi } from 'vitest';

import { buildOpeningDirectory } from '@daoyuan/domain/opening/directory-projection';
import { identifyOpeningDirectory } from '@daoyuan/domain/registry/opening-directory';

import {
  registrySnapshotPublicationSourceCodec,
} from '@daoyuan/registry/domain/snapshot-publication';
import {
  composeRegistryBootstrapBaseV1,
  composeRegistryIndexPublicationV1,
  type RegistryIndexCompositionBaseV1,
  type RegistryIndexCompositionPreviousV1,
} from './index-composer';

const sha = (character: string) => character.repeat(64);
const emptyDirectoryLocator = {pathname: 'workshop-static/registry/v1/opening-directories/067120783ddd58c9c2b137d00ebbdbd42393d00543116b955d77036e44706680.json', sha256: '067120783ddd58c9c2b137d00ebbdbd42393d00543116b955d77036e44706680', byteLength: 65};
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
const availabilityUpdatedAt = '2026-07-20T01:00:00.000Z';
const publisherProjectionChangedAt = '2026-07-20T00:30:00.000Z';

function release(
  version: string,
  options: Readonly<{
    recordId?: string;
    availability?: 'available' | 'yanked';
    hashCharacter?: string;
    scriptEntries?: number;
    /** Where the release's one image is published, if it has one. */
    thumbnail?: 'release-keyed' | 'package-shared';
  }> = {},
) {
  const recordId = options.recordId ?? packageRecordId;
  const hashCharacter = options.hashCharacter ?? 'b';
  const thumbnailSha256 = sha('d');
  const common = {
    version,
    displayName: `Composer fixture ${version}`,
    summary: 'A deterministic Registry Index composer fixture',
    tags: ['story'] as ['story'],
    publishedAt: '2026-07-20T00:00:00.000Z',
    // A counted script makes the release entry-content 2.
    contentVersion: options.scriptEntries ? 2 : 1,
    counts: {
      openingPresets: 0,
      dependencies: 1,
      conflicts: 0,
      worldbookEntries: 1,
      characterEntries: 0,
      regexEntries: 0,
      scriptEntries: options.scriptEntries ?? 0,
      styles: 0,
      assets: options.thumbnail ? 1 : 0,
    },
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    conflicts: {},
    thumbnail: options.thumbnail ? {
      pathname: options.thumbnail === 'package-shared'
        ? `packages/${recordId}/assets/${thumbnailSha256}.webp`
        : `packages/${recordId}/releases/${version}/assets/${thumbnailSha256}.webp`,
      sha256: thumbnailSha256,
      byteLength: 512,
      mediaType: 'image/webp',
      width: 64,
      height: 96,
      blurDataURL: 'data:image/webp;base64,AAAA',
    } as const : null,
    releaseDocument: {
      pathname: `packages/${recordId}/releases/${version}/release-document.json`,
      sha256: sha(hashCharacter),
      byteLength: 1_024,
      mediaType: 'application/json',
    },
    artifact: {
      sha256: sha(hashCharacter === 'f' ? 'e' : 'f'),
      byteLength: 2_048,
      mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
    },
  } as const;
  if (options.availability === 'yanked') {
    return { ...common, availability: 'yanked' as const };
  }
  return { ...common, availability: 'available' as const };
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

/** Fixtures are current in-memory projections; the current writer and reader validate them. */
function currentIndex(index: Omit<RegistryIndex, 'schemaVersion' | 'openingDirectory'>): RegistryIndex {
  return decodeRegistryIndexWire(encodeRegistryIndexWire({
    ...index,
    schemaVersion: RegistryIndexSchemaVersion,
    openingDirectory: emptyDirectoryLocator,
  }));
}

function currentIndexPackage(pkg: RegistryAvailablePackageV6) {
  const current = currentIndex({ cardManifests: [], packages: [pkg] }).packages[0];
  if (current?.availability !== 'available') {
    throw new TypeError('Expected an available Registry package fixture');
  }
  return current;
}

function releasePublishedSource(
  base: RegistryIndexCompositionBaseV1,
  version: string,
  options: Readonly<{
    recordId?: string;
    publisherDisplayName?: string;
    targetPackage?: RegistryAvailablePackageV6;
    scriptEntries?: number;
    thumbnail?: 'release-keyed' | 'package-shared';
  }> = {},
) {
  const recordId = options.recordId ?? packageRecordId;
  const currentPublisher = publisher(publisherId, options.publisherDisplayName);
  const nextRelease = release(version, { recordId, scriptEntries: options.scriptEntries, thumbnail: options.thumbnail });
  const existing = base.verifiedIndex.current.packages.find(
    ({ packageId: candidateId }) => candidateId === packageId,
  );
  const previousReleases = existing?.availability === 'available'
    ? existing.releases
      .filter(({ version: candidate }) => candidate !== version)
    : [];
  const targetPackage = options.targetPackage ?? {
    packageId,
    type: 'mod' as const,
    availability: 'available' as const,
    publisher: currentPublisher,
    releases: [nextRelease, ...previousReleases]
      .sort((left, right) => semver.rcompare(left.version, right.version)),
  };
  return registrySnapshotPublicationSourceCodec.encode({
    kind: 'release_published',
    releasePublicationId,
    plannedReleaseId,
    package: {
      packageRecordId: recordId,
      packageId,
      type: 'mod',
      publisher: currentPublisher,
    },
    release: nextRelease,
    targetPackage,
    publisherAuthority: {
      type: 'mod',
      publisher: {
        publisherId,
        publicProjectionRevision: 1,
        publicProjectionChangedAt: publisherProjectionChangedAt,
      },
    },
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
  const index = currentIndex({
    cardManifests: ([...cardManifests] as RegistryIndex['cardManifests']).sort((left, right) => semver.compare(
      left.coreVersion,
      right.coreVersion,
    )),
    packages: ([...packages] as RegistryIndex['packages']).sort((left, right) => (
      left.packageId.localeCompare(right.packageId)
    )),
  });
  const canonical = await identifyRegistryIndex(encodeRegistryIndexWire(index));
  return verifyRegistryIndexCanonicalBytes(canonical.bytes);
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
    targetPackage?: RegistryAvailablePackageV6;
    scriptEntries?: number;
    thumbnail?: 'release-keyed' | 'package-shared';
  }> = {},
) {
  const recordId = options.recordId ?? packageRecordId;
  return composeRegistryIndexPublicationV1({
    base,
    sourceEnvelope: releasePublishedSource(base, version, options),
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
  it('replays a frozen V2 plan byte-for-byte and uses compact V4 for a new scriptless plan', async () => {
    const historical = await identifyRegistryCanonicalJson(registryIndexWireSchemaV2, {
      schemaVersion: 2, cardManifests: [], packages: [], openingDirectory: emptyDirectoryLocator,
    });
    const base = { kind: 'previous' as const, verifiedIndex: await verifyRegistryIndexCanonicalBytes(historical.bytes) };
    const sourceEnvelope = { schemaVersion: 2, data: { kind: 'card_manifests_changed', cardManifests: [] } };
    const input = { base, sourceEnvelope, expectedReleaseExecutionIdentity: null };
    const recovered = await composeRegistryIndexPublicationV1({ ...input, frozenIndexIdentity: historical });
    expect(recovered.verifiedIndex.sourceSchemaVersion).toBe(2);
    expect(recovered.verifiedIndex.identity.bytes).toEqual(historical.bytes);
    const fresh = await composeRegistryIndexPublicationV1(input);
    expect(fresh.verifiedIndex.sourceSchemaVersion).toBe(4);
    const retried = await composeRegistryIndexPublicationV1({ ...input, frozenIndexIdentity: fresh.verifiedIndex.identity });
    expect(retried.verifiedIndex.identity.bytes).toEqual(fresh.verifiedIndex.identity.bytes);
    await expect(composeRegistryIndexPublicationV1({
      ...input, frozenIndexIdentity: { ...historical, sha256: '0'.repeat(64) },
    })).rejects.toMatchObject({
      reason: 'composed-index-invalid',
      cause: {
        name: 'AggregateError',
        errors: expect.arrayContaining([expect.objectContaining({ name: 'RegistryCanonicalWireBytesVerificationError', reason: expect.any(String) })]),
      },
    });
  });

  it('writes V5 only while an available release counts scripts', async () => {
    const base = await previousBase([modPackage({})]);
    const scripted = await composeRelease(base, '2.0.0', { scriptEntries: 2 });
    expect(scripted.verifiedIndex.sourceSchemaVersion).toBe(5);
    expect(scripted.verifiedIndex.identity.canonicalJson).toContain('"scriptEntries":2');
    const retried = await composeRegistryIndexPublicationV1({
      base,
      sourceEnvelope: releasePublishedSource(base, '2.0.0', { scriptEntries: 2 }),
      expectedReleaseExecutionIdentity: expectedReleaseExecution('2.0.0'),
      frozenIndexIdentity: scripted.verifiedIndex.identity,
    });
    expect(retried.verifiedIndex.identity.bytes).toEqual(scripted.verifiedIndex.identity.bytes);

    const withdrawn = await composeMutation({ kind: 'previous', verifiedIndex: scripted.verifiedIndex }, {
      kind: 'package_withdrawn',
      packageRecordId,
      availabilityRevision: 1,
      availabilityUpdatedAt,
      package: withdrawnPackage(modPackage({ versions: ['2.0.0', '1.0.0'] })),
    });
    expect(withdrawn.verifiedIndex.sourceSchemaVersion).toBe(4);
  });

  it('writes V6 only while a release thumbnail is package-shared and replays each compact plan exactly', async () => {
    const base = await previousBase([modPackage({})]);
    const shared = await composeRelease(base, '2.0.0', { thumbnail: 'package-shared' });
    expect(shared.verifiedIndex.sourceSchemaVersion).toBe(6);
    expect(shared.verifiedIndex.identity.canonicalJson).toContain('"pathnameVersion":2');
    const sharedRelease = shared.verifiedIndex.current.packages[0]?.availability === 'available'
      ? shared.verifiedIndex.current.packages[0].releases[0]
      : undefined;
    expect(sharedRelease?.thumbnail?.pathname).toBe(`packages/${packageRecordId}/assets/${sha('d')}.webp`);

    const releaseKeyed = await composeRelease(base, '2.0.0', { thumbnail: 'release-keyed' });
    expect(releaseKeyed.verifiedIndex.sourceSchemaVersion).toBe(4);
    const scriptedReleaseKeyed = await composeRelease(base, '2.0.0', { thumbnail: 'release-keyed', scriptEntries: 1 });
    expect(scriptedReleaseKeyed.verifiedIndex.sourceSchemaVersion).toBe(5);

    for (const [composed, options] of [
      [shared, { thumbnail: 'package-shared' }],
      [releaseKeyed, { thumbnail: 'release-keyed' }],
      [scriptedReleaseKeyed, { thumbnail: 'release-keyed', scriptEntries: 1 }],
    ] as const) {
      const retried = await composeRegistryIndexPublicationV1({
        base,
        sourceEnvelope: releasePublishedSource(base, '2.0.0', options),
        expectedReleaseExecutionIdentity: expectedReleaseExecution('2.0.0'),
        frozenIndexIdentity: composed.verifiedIndex.identity,
      });
      expect(retried.verifiedIndex.sourceSchemaVersion).toBe(composed.verifiedIndex.sourceSchemaVersion);
      expect(retried.verifiedIndex.identity.bytes).toEqual(composed.verifiedIndex.identity.bytes);
    }
  });

  it('replays a plan frozen at a higher compact version than its Index needs without re-choosing', async () => {
    const base = await previousBase([modPackage({})]);
    const sourceEnvelope = releasePublishedSource(base, '2.0.0', { thumbnail: 'release-keyed' });
    const fresh = await composeRegistryIndexPublicationV1({
      base, sourceEnvelope, expectedReleaseExecutionIdentity: expectedReleaseExecution('2.0.0'),
    });
    const frozenV6 = await identifyRegistryIndex(encodeRegistryIndexWireAt(6, fresh.verifiedIndex.current));
    const frozenV5 = await identifyRegistryIndex(encodeRegistryIndexWireAt(5, fresh.verifiedIndex.current));

    for (const [frozen, schemaVersion] of [[frozenV5, 5], [frozenV6, 6]] as const) {
      const replayed = await composeRegistryIndexPublicationV1({
        base, sourceEnvelope, expectedReleaseExecutionIdentity: expectedReleaseExecution('2.0.0'),
        frozenIndexIdentity: frozen,
      });
      expect(replayed.verifiedIndex.sourceSchemaVersion).toBe(schemaVersion);
      expect(replayed.verifiedIndex.identity.bytes).toEqual(frozen.bytes);
    }
  });

  it('recovers a frozen V3 plan without requiring its historical records to fit V4', async () => {
    const frozenBytes = new TextEncoder().encode(
      '{"cardManifests":[],"openingDirectory":{"byteLength":65,"pathname":"workshop-static/registry/v1/opening-directories/067120783ddd58c9c2b137d00ebbdbd42393d00543116b955d77036e44706680.json","sha256":"067120783ddd58c9c2b137d00ebbdbd42393d00543116b955d77036e44706680"},"packages":[{"availability":"available","packageId":"mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.frozen","publisher":{"currentAvatarUrl":null,"currentDisplayName":"Frozen publisher","publisherId":"pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},"releases":[{"artifact":{"byteLength":512,"mediaType":"application/vnd.daoyuan.dymod+zip","sha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"},"availability":"available","conflicts":{},"counts":{"assets":0,"characterEntries":0,"conflicts":0,"dependencies":1,"openingPresets":0,"regexEntries":0,"styles":0,"worldbookEntries":1},"dependencies":{"daoyuan.core":">=5.2.0 <6.0.0"},"displayName":"Frozen V3","publishedAt":"2026-09-13T00:00:00.000Z","releaseDocument":{"byteLength":256,"mediaType":"application/json","pathname":"packages/018f0000-0000-7000-8000-000000000002/releases/2.0.0/release-document.json","sha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"},"summary":"Historical package records","tags":[],"thumbnail":null,"version":"2.0.0"},{"artifact":{"byteLength":512,"mediaType":"application/vnd.daoyuan.dymod+zip","sha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"},"availability":"available","conflicts":{},"counts":{"assets":0,"characterEntries":0,"conflicts":0,"dependencies":1,"openingPresets":0,"regexEntries":0,"styles":0,"worldbookEntries":1},"dependencies":{"daoyuan.core":">=5.2.0 <6.0.0"},"displayName":"Frozen V3","publishedAt":"2026-09-13T00:00:00.000Z","releaseDocument":{"byteLength":256,"mediaType":"application/json","pathname":"packages/018f0000-0000-7000-8000-000000000003/releases/1.0.0/release-document.json","sha256":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"},"summary":"Historical package records","tags":[],"thumbnail":null,"version":"1.0.0"}],"type":"mod"}],"schemaVersion":3}',
    );
    const previous = await verifyRegistryIndexCanonicalBytes(frozenBytes);
    const input = {
      base: { kind: 'previous' as const, verifiedIndex: previous },
      sourceEnvelope: { schemaVersion: 3, data: { kind: 'card_manifests_changed', cardManifests: [] } },
      expectedReleaseExecutionIdentity: null,
    };

    const recovered = await composeRegistryIndexPublicationV1({
      ...input,
      frozenIndexIdentity: previous.identity,
    });
    expect(recovered.verifiedIndex.sourceSchemaVersion).toBe(3);
    expect(recovered.verifiedIndex.identity.bytes).toEqual(frozenBytes);
    await expect(composeRegistryIndexPublicationV1({
      ...input,
      frozenIndexIdentity: { ...previous.identity, sha256: '0'.repeat(64) },
    })).rejects.toMatchObject({ reason: 'composed-index-invalid' });

  });

  it('recovers a frozen V1 metadata plan while new scriptless compositions write compact V4', async () => {
    const initial = encodeRegistryCanonicalJson(registryIndexWireSchemaV1, {
      schemaVersion: 1, cardManifests: [], packages: [],
    });
    const base = { kind: 'previous' as const, verifiedIndex: await verifyRegistryIndexCanonicalBytes(initial.bytes) };
    const cardManifests = [await loadPublishedCardManifest('5.2.0')];
    const sourceEnvelope = { schemaVersion: 1, data: { kind: 'card_manifests_changed', cardManifests } };
    const frozen = await identifyRegistryCanonicalJson(registryIndexWireSchemaV1, {
      schemaVersion: 1, cardManifests, packages: [],
    });
    const input = { base, sourceEnvelope, expectedReleaseExecutionIdentity: null };

    const recovered = await composeRegistryIndexPublicationV1({ ...input, frozenIndexIdentity: frozen });
    expect(recovered).toMatchObject({
      kind: 'card_manifests_changed', openingDirectory: null,
      verifiedIndex: { sourceSchemaVersion: 1, identity: { sha256: frozen.sha256, byteLength: frozen.byteLength } },
    });
    expect(recovered.verifiedIndex.identity.bytes).toEqual(frozen.bytes);
    const fresh = await composeRegistryIndexPublicationV1(input);
    expect(fresh.verifiedIndex.sourceSchemaVersion).toBe(4);
    expect(fresh.verifiedIndex.current.openingDirectory).not.toBeNull();

    await expect(composeRegistryIndexPublicationV1({
      ...input,
      sourceEnvelope: registrySnapshotPublicationSourceCodec.encode({ kind: 'card_manifests_changed', cardManifests }),
      frozenIndexIdentity: frozen,
    })).rejects.toMatchObject({ reason: 'composed-index-invalid' });
  });

  it.each(['sha256', 'byteLength'] as const)('rejects a frozen V1 plan with mismatched %s', async (field) => {
    const initial = await identifyRegistryCanonicalJson(registryIndexWireSchemaV1, {
      schemaVersion: 1, cardManifests: [], packages: [],
    });
    const identity = { sha256: initial.sha256, byteLength: initial.byteLength };
    if (field === 'sha256') identity.sha256 = sha('a');
    else identity.byteLength += 1;
    await expect(composeRegistryIndexPublicationV1({
      base: { kind: 'previous', verifiedIndex: await verifyRegistryIndexCanonicalBytes(initial.bytes) },
      sourceEnvelope: { schemaVersion: 1, data: { kind: 'card_manifests_changed', cardManifests: [] } },
      expectedReleaseExecutionIdentity: null,
      frozenIndexIdentity: identity,
    })).rejects.toMatchObject({ reason: 'composed-index-invalid' });
  });

  it('publishes and replays a mixed catalog without reconstructing components for native cores', async () => {
    const legacy = await loadPublishedCardManifest('5.2.0');
    const { card } = await loadPublishedCardCoreSnapshot('5.6.0');
    const cardManifests = [legacy, card];
    const base = await composeRegistryBootstrapBaseV1({ cardManifests: [legacy], packages: [] });
    const sourceEnvelope = registrySnapshotPublicationSourceCodec.encode({ kind: 'card_manifests_changed', cardManifests });
    expect(registrySnapshotPublicationSourceCodec.safeDecode({ ...sourceEnvelope, schemaVersion: 5 }).success).toBe(false);
    const input = { base, sourceEnvelope, expectedReleaseExecutionIdentity: null };
    const { verifiedIndex } = await composeRegistryIndexPublicationV1(input);
    expect(verifiedIndex.sourceSchemaVersion).toBe(7);
    expect(verifiedIndex.current.cardManifests).toEqual(cardManifests);
    const retry = await composeRegistryIndexPublicationV1({ ...input, frozenIndexIdentity: verifiedIndex.identity });
    expect(retry.verifiedIndex.identity.bytes).toEqual(verifiedIndex.identity.bytes);
  });

  it('builds one complete deterministic bootstrap base, then overlays the planned release', async () => {
    const [v51, v52, v54] = await Promise.all([
      loadPublishedCardManifest('5.1.0'),
      loadPublishedCardManifest('5.2.0'),
      loadPublishedCardManifest('5.4.0'),
    ]);
    const existingMod = modPackage({
      id: `mod:${secondPublisherId}.bootstrap_mod`,
      publisherId: secondPublisherId,
      recordId: thirdRecordId,
    });
    const bootstrapInput = {
      cardManifests: [v54, v52, v51],
      packages: [existingMod, dlcPackage()],
    };

    const [bootstrap, retriedBootstrap] = await Promise.all([
      composeRegistryBootstrapBaseV1(bootstrapInput),
      composeRegistryBootstrapBaseV1(bootstrapInput),
    ]);
    expect(bootstrap.verifiedIndex.identity.bytes)
      .toEqual(retriedBootstrap.verifiedIndex.identity.bytes);

    const result = await composeRelease(bootstrap, '1.0.0');
    expect(result.kind).toBe('release_published');
    if (result.kind === 'snapshot_renewal') throw new TypeError('Expected mutation');
    expect(result.verifiedIndex.current.cardManifests).toEqual([v51, v52, v54]);
    expect(result.verifiedIndex.current.packages.map(({ packageId: id }) => id)).toEqual([
      'dlc:daoyuan.bootstrap_fixture',
      packageId,
      `mod:${secondPublisherId}.bootstrap_mod`,
    ]);
  });

  it('overlays the first release onto valid manifests without package history', async () => {
    const v51 = await loadPublishedCardManifest('5.1.0');
    const bootstrap = await composeRegistryBootstrapBaseV1({
      cardManifests: [v51],
      packages: [],
    });

    expect(bootstrap.verifiedIndex.current).toMatchObject({
      cardManifests: [{ coreVersion: '5.1.0' }],
      packages: [],
    });

    const firstRelease = await composeRelease(bootstrap, '1.0.0');
    expect(firstRelease.verifiedIndex.current.packages.map(({ packageId: id }) => id))
      .toEqual([packageId]);
  });

  it('never composes a release under a card-owned identity', async () => {
    const base = await previousBase([]);
    const nextRelease = release('5.8.0', { recordId: thirdRecordId });
    const pool = { packageId: injectionId, type: 'dlc', publisher: null } as const;
    await expect(composeRegistryIndexPublicationV1({
      base,
      sourceEnvelope: registrySnapshotPublicationSourceCodec.encode({
        kind: 'release_published', releasePublicationId, plannedReleaseId,
        package: { ...pool, packageRecordId: thirdRecordId },
        release: nextRelease,
        targetPackage: { ...pool, availability: 'available', releases: [nextRelease] },
        publisherAuthority: { type: 'dlc', publisher: null },
      }),
      expectedReleaseExecutionIdentity: expectedReleaseExecution('5.8.0', thirdRecordId),
    })).rejects.toMatchObject({ reason: 'release-package-record-mismatch' });
  });

  it('refuses to restore an external release over the built-in injection', async () => {
    const pool = dlcPackage();
    const original = { ...pool, packageId: injectionId, releases: [...pool.releases] };
    const base = await previousBase([original]);
    await expect(composeMutation(base, {
      kind: 'package_restored', packageRecordId: secondRecordId, availabilityRevision: 2, availabilityUpdatedAt,
      package: currentIndexPackage(original),
    })).rejects.toMatchObject({ reason: 'release-package-record-mismatch' });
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

    expect(result.verifiedIndex.current.packages.map(({ packageId: id }) => id)).toEqual([
      packageId,
      `mod:${secondPublisherId}.zeta_fixture`,
    ]);
    expect(result.verifiedIndex.current.packages[0].releases.map(({ version }) => version))
      .toEqual(['4.0.0', '3.0.0', '1.0.0']);
  });

  it('cross-checks trusted release execution identity and converges exact retries', async () => {
    const base = await previousBase([modPackage({ versions: ['3.0.0', '1.0.0'] })]);
    await expect(composeRegistryIndexPublicationV1({
      base,
      sourceEnvelope: releasePublishedSource(base, '4.0.0'),
      expectedReleaseExecutionIdentity: {
        ...expectedReleaseExecution('4.0.0'),
        plannedReleaseId: '018f0000-0000-7000-8000-000000000099',
      },
    })).rejects.toMatchObject({ reason: 'invalid-release-execution-identity' });
    const replayed = await composeRelease(base, '3.0.0');
    expect(replayed.verifiedIndex.identity).toEqual(base.verifiedIndex.identity);
    await expect(composeRelease(base, '2.0.0'))
      .rejects.toMatchObject({ reason: 'release-version-not-newer' });
  });

  it('rejects package-record reuse and converges current publisher authority', async () => {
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
    const renamed = await composeRelease(
      await previousBase([sibling]),
      '1.0.0',
      { publisherDisplayName: 'Changed publisher' },
    );
    expect(renamed.verifiedIndex.current.packages).toMatchObject([
      { packageId, publisher: { currentDisplayName: 'Changed publisher' } },
      { packageId: sibling.packageId, publisher: { currentDisplayName: 'Changed publisher' } },
    ]);
    expect(renamed.kind === 'snapshot_renewal' ? null : renamed.change).toEqual({
      openingSources: false,
      publisherIds: [publisherId],
    });
  });

  it('reports no publisher change for an update under an unchanged publisher', async () => {
    const sibling = modPackage({ id: `mod:${publisherId}.sibling_fixture`, recordId: secondRecordId });
    const base = await previousBase([modPackage({}), sibling]);
    const updated = await composeRelease(base, '2.0.0');

    expect(updated.kind === 'snapshot_renewal' ? null : updated.change).toEqual({
      openingSources: false, publisherIds: [],
    });
    // Overlay keeps each untouched package object, so the comparison stays by identity.
    expect(updated.verifiedIndex.current.packages[1]).toEqual(base.verifiedIndex.current.packages[1]);
    const bootstrapped = await composeRelease(
      await composeRegistryBootstrapBaseV1({ cardManifests: [await loadPublishedCardManifest('5.1.0')], packages: [] }),
      '1.0.0',
    );
    expect(bootstrapped.kind === 'snapshot_renewal' ? undefined : bootstrapped.change).toBeNull();
  });

  it('converges a failed package restore and stale profile before adding a release', async () => {
    const stale = modPackage({ publisherDisplayName: 'Stale publisher' });
    const sibling = modPackage({
      id: `mod:${publisherId}.sibling_fixture`,
      recordId: secondRecordId,
      publisherDisplayName: 'Stale publisher',
    });
    const currentPublisher = publisher(publisherId, 'Current publisher');
    const targetPackage: RegistryAvailablePackageV6 = {
      ...stale,
      publisher: currentPublisher,
      releases: [
        release('2.0.0'),
        ...stale.releases,
      ],
    };
    const result = await composeRelease(
      await previousBase([withdrawnPackage(stale), sibling]),
      '2.0.0',
      {
        publisherDisplayName: 'Current publisher',
        targetPackage,
      },
    );

    expect(result.verifiedIndex.current.packages).toMatchObject([
      {
        packageId,
        availability: 'available',
        publisher: { currentDisplayName: 'Current publisher' },
        releases: [{ version: '2.0.0' }, { version: '1.0.0' }],
      },
      {
        packageId: sibling.packageId,
        publisher: { currentDisplayName: 'Current publisher' },
      },
    ]);
  });

  it.each([
    {
      base: 'previous',
      setup: (v51: unknown) => previousBase([modPackage({})], [v51]),
      overlaid: (base: RegistryIndexCompositionBaseV1) => base.verifiedIndex.current,
    },
    {
      base: 'bootstrap',
      setup: (v51: unknown) => composeRegistryBootstrapBaseV1({ cardManifests: [v51], packages: [] }),
      overlaid: () => null,
    },
  ])('offers the Index it overlays to the opening directory resolver from a $base base', async ({ setup, overlaid }) => {
    const [v51, v52] = await Promise.all([
      loadPublishedCardManifest('5.1.0'),
      loadPublishedCardManifest('5.2.0'),
    ]);
    const base = await setup(v51);
    const emptyDirectory = await identifyOpeningDirectory(buildOpeningDirectory([]));
    const resolveOpeningDirectory = vi.fn(async (_index: RegistryIndex, _previous: RegistryIndexCompositionPreviousV1 | null) => ({ directory: emptyDirectory, stored: false }));

    const result = await composeRegistryIndexPublicationV1({
      base,
      sourceEnvelope: registrySnapshotPublicationSourceCodec.encode({ kind: 'card_manifests_changed', cardManifests: [v51, v52] }),
      expectedReleaseExecutionIdentity: null,
      resolveOpeningDirectory,
    });

    expect(resolveOpeningDirectory).toHaveBeenCalledOnce();
    const [target, previous] = resolveOpeningDirectory.mock.calls[0]!;
    expect(target).toMatchObject({
      cardManifests: result.verifiedIndex.current.cardManifests,
      packages: result.verifiedIndex.current.packages,
    });
    expect(previous?.index ?? null).toBe(overlaid(base));
    expect(previous?.change ?? null).toEqual(previous === null ? null : {
      openingSources: false, publisherIds: [],
    });
    expect(result).toMatchObject({ change: previous?.change ?? null });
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
    expect(result.verifiedIndex.current.cardManifests.map(({ coreVersion }) => coreVersion))
      .toEqual(['5.1.0', '5.2.0']);

    await expect(composeMutation(base, {
      kind: 'card_manifests_changed',
      cardManifests: [{
        ...v51,
        source: { ...v51.source, formalName: v52.source.formalName },
      }, v52],
    })).rejects.toMatchObject({ reason: 'composed-index-invalid' });
  });

  it('converges release target states with canonical artifact discovery', async () => {
    const base = await previousBase([modPackage({})]);
    const yanked = await composeMutation(base, {
      kind: 'release_yanked',
      packageId,
      version: '1.0.0',
      releaseId,
      availabilityRevision: 1,
      availabilityUpdatedAt,
    });
    const yankedPackage = yanked.verifiedIndex.current.packages[0];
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
        availabilityRevision: 1,
        availabilityUpdatedAt,
      },
    )).resolves.toMatchObject({
      kind: 'release_yanked',
      verifiedIndex: { identity: yanked.verifiedIndex.identity },
    });

    const restored = await composeMutation(
      { kind: 'previous', verifiedIndex: yanked.verifiedIndex },
      {
        kind: 'release_restored',
        packageId,
        version: '1.0.0',
        releaseId,
        availabilityRevision: 2,
        availabilityUpdatedAt,
        artifactPathname: `packages/${packageRecordId}/releases/1.0.0/artifact.dymod`,
      },
    );
    expect(restored.verifiedIndex.current.packages[0].releases[0]).toMatchObject({
      availability: 'available',
    });
    expect(
      restored.verifiedIndex.current.packages[0].releases[0].artifact,
    ).not.toHaveProperty('pathname');
    await expect(composeMutation(base, {
      kind: 'release_restored',
      packageId,
      version: '1.0.0',
      releaseId,
      availabilityRevision: 2,
      availabilityUpdatedAt,
      artifactPathname: `packages/${packageRecordId}/releases/1.0.0/artifact.dymod`,
    })).resolves.toMatchObject({
      kind: 'release_restored',
      verifiedIndex: { identity: base.verifiedIndex.identity },
    });
  });

  it('rejects restoration when artifact locator belongs to another package record', async () => {
    const base = await previousBase([modPackage({ availability: 'yanked' })]);
    await expect(composeMutation(base, {
      kind: 'release_restored',
      packageId,
      version: '1.0.0',
      releaseId,
      availabilityRevision: 2,
      availabilityUpdatedAt,
      artifactPathname: `packages/${secondRecordId}/releases/1.0.0/artifact.dymod`,
    })).rejects.toMatchObject({ reason: 'restored-artifact-identity-mismatch' });
  });

  it('converges package A/B targets in every direction', async () => {
    const original = modPackage({ versions: ['2.0.0', '1.0.0'] });
    const tombstone = withdrawnPackage(original);
    const base = await previousBase([original]);
    const withdrawn = await composeMutation(base, {
      kind: 'package_withdrawn',
      packageRecordId,
      availabilityRevision: 1,
      availabilityUpdatedAt,
      package: tombstone,
    });
    expect(withdrawn.verifiedIndex.current.packages[0]).toEqual(tombstone);

    const alreadyWithdrawn = await composeMutation(
      { kind: 'previous', verifiedIndex: withdrawn.verifiedIndex },
      {
        kind: 'package_withdrawn',
        packageRecordId,
        availabilityRevision: 3,
        availabilityUpdatedAt,
        package: tombstone,
      },
    );
    expect(alreadyWithdrawn.verifiedIndex.identity).toEqual(withdrawn.verifiedIndex.identity);

    const restored = await composeMutation(
      { kind: 'previous', verifiedIndex: withdrawn.verifiedIndex },
      {
        kind: 'package_restored',
        packageRecordId,
        availabilityRevision: 2,
        availabilityUpdatedAt,
        package: currentIndexPackage(original),
      },
    );
    expect(restored.verifiedIndex.current.packages[0]).toEqual(
      currentIndexPackage(original),
    );

    const alreadyAvailable = await composeMutation(base, {
      kind: 'package_restored',
      packageRecordId,
      availabilityRevision: 2,
      availabilityUpdatedAt,
      package: currentIndexPackage(original),
    });
    expect(alreadyAvailable.verifiedIndex.identity).toEqual(base.verifiedIndex.identity);
  });

  it('rejects tampered package targets and preserves V1 transition semantics', async () => {
    const original = modPackage({ versions: ['2.0.0', '1.0.0'] });
    const tombstone = withdrawnPackage(original);
    const base = await previousBase([original]);
    const currentOriginal = currentIndexPackage(original);
    const changedHistory = {
      ...currentOriginal,
      releases: [{
        ...currentOriginal.releases[0],
        dependencies: { 'daoyuan.core': '>=5.1.0 <6.0.0' },
      }, currentOriginal.releases[1]],
    };
    await expect(composeMutation(base, {
      kind: 'package_withdrawn',
      packageRecordId,
      availabilityRevision: 1,
      availabilityUpdatedAt,
      package: {
        ...tombstone,
        releases: [{
          ...tombstone.releases[0],
          dependencies: { 'daoyuan.core': '>=5.1.0 <6.0.0' },
        }, tombstone.releases[1]],
      },
    })).rejects.toMatchObject({ reason: 'restored-package-history-mismatch' });

    const withdrawn = await composeMutation(base, {
      kind: 'package_withdrawn',
      packageRecordId,
      availabilityRevision: 1,
      availabilityUpdatedAt,
      package: tombstone,
    });
    await expect(composeMutation(
      { kind: 'previous', verifiedIndex: withdrawn.verifiedIndex },
      {
        kind: 'package_restored',
        packageRecordId,
        availabilityRevision: 2,
        availabilityUpdatedAt,
        package: changedHistory,
      },
    )).rejects.toMatchObject({ reason: 'restored-package-history-mismatch' });

  });

  it('updates every current package for one publisher and converges an empty target', async () => {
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
      publicProjectionRevision: 1,
      publicProjectionChangedAt: publisherProjectionChangedAt,
      publisher: changedPublisher,
    });
    const matchingDisplayNames = result.verifiedIndex.current.packages.flatMap((pkg) => (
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
      publicProjectionRevision: 1,
      publicProjectionChangedAt: publisherProjectionChangedAt,
      publisher: publisher(missingPublisherId, 'Missing publisher'),
    })).resolves.toMatchObject({
      kind: 'publisher_profile_changed',
      verifiedIndex: { identity: base.verifiedIndex.identity },
    });
  });

  it('renews the verified Index only when the source pins its identity', async () => {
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
    expect(result.verifiedIndex).toBe(previous);

    for (const indexIdentity of [
      { ...source.indexIdentity, sha256: sha('f') },
      { ...source.indexIdentity, byteLength: previous.identity.byteLength + 1 },
    ]) {
      await expect(composeMutation(
        { kind: 'previous', verifiedIndex: previous },
        { ...source, indexIdentity },
      )).rejects.toMatchObject({ reason: 'renewal-index-identity-mismatch' });
    }
  });

  it('renews historical V1 bytes without rewriting their immutable identity', async () => {
    const historical = encodeRegistryCanonicalJson(registryIndexWireSchemaV1, {
      schemaVersion: 1,
      cardManifests: [],
      packages: [{...modPackage({}), releases: modPackage({}).releases.map(({contentVersion: _contentVersion, counts: {openingPresets: _openingPresets, scriptEntries: _scriptEntries, ...counts}, ...release}) => ({...release, counts}))}],
    });
    const previous = await verifyRegistryIndexCanonicalBytes(historical.bytes);
    const result = await composeMutation(
      { kind: 'previous', verifiedIndex: previous },
      {
        kind: 'snapshot_renewal',
        indexIdentity: {
          sha256: previous.identity.sha256,
          byteLength: previous.identity.byteLength,
        },
      },
    );

    expect(result.verifiedIndex).toMatchObject({
      sourceSchemaVersion: 1,
      current: { schemaVersion: RegistryIndexSchemaVersion, openingDirectory: null },
      identity: {
        sha256: previous.identity.sha256,
        canonicalJson: historical.canonicalJson,
      },
    });
  });

  it('rejects an oversized full package target before composition', async () => {
    const versions = Array.from(
      { length: 256 },
      (_, index) => `${256 - index}.0.0`,
    );
    const base = await previousBase([modPackage({ versions })]);
    // The release-count bound rejects the package before its releases are parsed;
    // the package's type tag selects the schema that reports it.
    await expect(composeRelease(base, '257.0.0')).rejects.toMatchObject({
      issues: [expect.objectContaining({
        code: 'too_big',
        maximum: 256,
        path: ['data', 'targetPackage', 'releases'],
      })],
    });
  });

  it('does not allow non-publication mutations to use a bootstrap base', async () => {
    const v52 = await loadPublishedCardManifest('5.2.0');
    const bootstrap = await composeRegistryBootstrapBaseV1({
      cardManifests: [v52],
      packages: [{...modPackage({}), releases: modPackage({}).releases.map(({contentVersion: _contentVersion, counts: {openingPresets: _openingPresets, scriptEntries: _scriptEntries, ...counts}, ...release}) => ({...release, counts}))}],
    });
    await expect(composeMutation(bootstrap, {
      kind: 'package_withdrawn',
      packageRecordId,
      availabilityRevision: 1,
      availabilityUpdatedAt,
      package: withdrawnPackage(),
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
    expect(composed.verifiedIndex.current.packages).toEqual([]);
    expect(composed.verifiedIndex.current.cardManifests.map(({ coreVersion }) => (
      coreVersion
    ))).toEqual(['5.1.0', '5.2.0']);
  });
});
