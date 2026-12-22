import { beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { withReplicaFixtureWrites } from '@daoyuan/database/testing/workshop/pglite';
import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { registrySnapshotPublicationSourceCodec } from '@daoyuan/registry/domain/snapshot-publication';

import { createDrizzleRegistryPublicationPersistence } from './drizzle-persistence';
import { publicStoreIdentityForEnvironment } from '@daoyuan/publication/domain/shared';
import type { RegistryConsumerCachePackageRead, RegistryConsumerCacheRequestRead } from './persistence';

const PUBLISHER = `pub_v1_${'a'.repeat(32)}`;
const OTHER_PUBLISHER = `pub_v1_${'b'.repeat(32)}`;
const CREATED_AT = '2026-07-20T01:00:00.000Z';
const CHANGED_AT = '2026-07-21T01:00:00.000Z';

/** A distinct UUIDv7 per fixture row. */
function id(sequence: number): string {
  return `019b1022-8a8e-7a86-96e8-${sequence.toString(16).padStart(12, '0')}`;
}

const profiles = { owner: id(1), other: id(2), staff: id(3) } as const;

type PackageFixture = Readonly<{
  packageRecordId: string;
  slug: string;
  type: 'mod' | 'dlc';
  ownerProfileId: string | null;
  publisherId: string | null;
  state: 'draft' | 'published' | 'withdrawn';
}>;

function modPackage(
  packageRecordId: string,
  slug: string,
  state: PackageFixture['state'] = 'published',
  publisherId = PUBLISHER,
): PackageFixture {
  return {
    packageRecordId, slug, type: 'mod', state, publisherId,
    ownerProfileId: publisherId === PUBLISHER ? profiles.owner : profiles.other,
  };
}

const own = modPackage(id(10), 'own_package');
const sibling = modPackage(id(11), 'sibling_package');
const withdrawn = modPackage(id(12), 'withdrawn_package', 'withdrawn');
const draft = modPackage(id(13), 'draft_package', 'draft');
const other = modPackage(id(14), 'other_package', 'published', OTHER_PUBLISHER);
const dlc: PackageFixture = {
  packageRecordId: id(15), slug: 'expansion', type: 'dlc',
  ownerProfileId: null, publisherId: null, state: 'published',
};

const packageIdOf = (pkg: PackageFixture) => (
  pkg.type === 'dlc' ? `dlc:daoyuan.${pkg.slug}` : `mod:${pkg.publisherId}.${pkg.slug}`
);

type ReleaseFixture = Readonly<{
  releaseId: string;
  pkg: PackageFixture;
  version: string;
  environment: 'preview' | 'production';
  yanked?: boolean;
}>;

const releases = {
  ownYanked: { releaseId: id(20), pkg: own, version: '1.0.0', environment: 'preview', yanked: true },
  ownCurrent: { releaseId: id(21), pkg: own, version: '1.1.0', environment: 'preview' },
  ownProduction: { releaseId: id(22), pkg: own, version: '2.0.0', environment: 'production' },
  sibling: { releaseId: id(23), pkg: sibling, version: '1.0.0', environment: 'preview' },
  withdrawn: { releaseId: id(24), pkg: withdrawn, version: '1.0.0', environment: 'preview' },
  other: { releaseId: id(25), pkg: other, version: '1.0.0', environment: 'preview' },
  dlc: { releaseId: id(26), pkg: dlc, version: '1.0.0', environment: 'preview' },
} as const satisfies Record<string, ReleaseFixture>;

let testDatabase: WorkshopPGliteTestDatabase;
const persistence = createDrizzleRegistryPublicationPersistence();

function inTransaction<Value>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Value>,
): Promise<Value> {
  return testDatabase.execute((database) => database.transaction(operation));
}

async function insertPackage(pkg: PackageFixture): Promise<void> {
  const withdrawnAt = pkg.state === 'withdrawn' ? CHANGED_AT : null;
  await testDatabase.database.query(`
    insert into workshop_packages (
      package_record_id, type, slug, owner_profile_id, publisher_id,
      created_by_profile_id, first_published_at, deleted_at, deleted_by_profile_id,
      availability_revision, availability_updated_at, created_at, updated_at
    ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $11)
  `, [
    pkg.packageRecordId, pkg.type, pkg.slug, pkg.ownerProfileId, pkg.publisherId,
    pkg.ownerProfileId ?? profiles.staff,
    pkg.state === 'draft' ? null : CREATED_AT,
    withdrawnAt, withdrawnAt === null ? null : profiles.staff,
    withdrawnAt === null ? 0 : 1,
    withdrawnAt ?? CREATED_AT,
    CREATED_AT,
  ]);
}

async function insertRelease(release: ReleaseFixture, sequence: number): Promise<void> {
  const yankedAt = release.yanked === true ? CHANGED_AT : null;
  await testDatabase.database.query(`
    insert into workshop_package_releases (
      release_id, release_publication_id, build_id, package_record_id,
      content_hash, version, display_name, summary, tags, environment,
      manifest_envelope, manifest_hash, manifest_byte_length,
      signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
      published_at, yanked_at, yanked_by_profile_id,
      availability_revision, availability_updated_at
    ) values (
      $1, $2, $3, $4, $5, $6, 'Cache Scope Fixture', 'A release whose pages a refresh reaches.',
      '{}'::text[], $7, '{}'::jsonb, $5, 1, 'Ed25519', 'fixture-key', $14, $8,
      $9, $10, $11, $12, $13
    )
  `, [
    release.releaseId, id(100 + sequence), id(200 + sequence), release.pkg.packageRecordId,
    'c'.repeat(64), release.version, release.environment, id(300 + sequence),
    CREATED_AT, yankedAt, yankedAt === null ? null : profiles.owner,
    yankedAt === null ? 0 : 1, yankedAt ?? CREATED_AT, release.environment,
  ]);
}

type RequestFixture = Readonly<{
  requestId: string;
  kind: RegistryConsumerCacheRequestRead['kind'];
  packageRecordId?: string;
  releaseId?: string;
  releasePublication?: Readonly<{ releasePublicationId: string; plannedReleaseId: string }>;
  sourceAvailabilityRevision?: number;
  /** The source members the stored row shape binds; the rest of a source is never read. */
  data: Readonly<Record<string, unknown>>;
  /** A complete stored source, in place of the partial v5 source built from `data`. */
  source?: unknown;
}>;

async function insertRequest(request: RequestFixture): Promise<void> {
  await testDatabase.database.query(`
    insert into workshop_registry_publication_requests (
      request_id, environment, trust_domain, kind, idempotency_key,
      package_record_id, release_id, release_publication_id, planned_release_id,
      source_availability_revision, source_changed_at, source_envelope,
      source_hash, status, allocated_generation, completed_at
    ) values (
      $1, 'preview', 'preview', $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11,
      'succeeded', 1, $9
    )
  `, [
    request.requestId, request.kind, `cache-scope:${request.requestId}`,
    request.packageRecordId ?? null, request.releaseId ?? null,
    request.releasePublication?.releasePublicationId ?? null,
    request.releasePublication?.plannedReleaseId ?? null,
    request.sourceAvailabilityRevision ?? null, CHANGED_AT,
    JSON.stringify(request.source ?? { schemaVersion: 5, data: { kind: request.kind, ...request.data } }),
    'd'.repeat(64),
  ]);
}

function releasePublished(requestId: string, packageRecordId: string): RequestFixture {
  const releasePublication = { releasePublicationId: id(400), plannedReleaseId: id(401) };
  return {
    requestId, kind: 'release_published', packageRecordId, releasePublication,
    sourceAvailabilityRevision: 0,
    data: { ...releasePublication, package: { packageRecordId } },
  };
}

function profileChanged(requestId: string, publisherId: string): RequestFixture {
  return { requestId, kind: 'publisher_profile_changed', data: { publisherId } };
}

/** Literal profile-change source data as sources v1 and v2 froze it: their publishers carry no avatar. */
const profileDataV1 = {
  kind: 'publisher_profile_changed',
  publisherId: PUBLISHER,
  publisher: { publisherId: PUBLISHER, currentDisplayName: 'Cache Scope Publisher', currentAvatarUrl: null },
  publicProjectionRevision: 1,
  publicProjectionChangedAt: CHANGED_AT,
} as const;

/** Literal profile-change source data as sources v3 through v5 froze it, with a Discord avatar. */
const profileDataV3 = {
  kind: 'publisher_profile_changed',
  publisherId: PUBLISHER,
  publisher: {
    publisherId: PUBLISHER,
    currentDisplayName: 'Cache Scope Publisher',
    currentAvatarUrl: 'https://cdn.discordapp.com/avatars/123/abcdef.webp?size=128',
  },
  publicProjectionRevision: 2,
  publicProjectionChangedAt: CHANGED_AT,
} as const;

/** The port promises no order, so packages and their versions compare as sets. */
function unordered(packages: readonly RegistryConsumerCachePackageRead[]) {
  return packages
    .map(pkg => ({ ...pkg, versions: [...pkg.versions].sort() }))
    .sort((left, right) => left.packageId.localeCompare(right.packageId));
}

const requests = {
  published: releasePublished(id(30), own.packageRecordId),
  yanked: {
    requestId: id(31), kind: 'release_yanked', packageRecordId: own.packageRecordId,
    releaseId: releases.ownYanked.releaseId, sourceAvailabilityRevision: 1,
    data: { releaseId: releases.ownYanked.releaseId },
  },
  profile: profileChanged(id(32), PUBLISHER),
  cards: { requestId: id(33), kind: 'card_manifests_changed', data: {} },
} as const satisfies Record<string, RequestFixture>;

async function seed(extraRequests: readonly RequestFixture[] = []): Promise<void> {
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    for (const pkg of [own, sibling, withdrawn, draft, other, dlc]) await insertPackage(pkg);
    for (const [index, release] of Object.values(releases).entries()) await insertRelease(release, index);
    for (const request of [...Object.values(requests), ...extraRequests]) await insertRequest(request);
  });
}

// Without snapshots no directory or publisher projection is known unchanged.
const succeeded = {
  environment: 'preview', trustDomain: 'preview', status: 'succeeded',
  openingDirectoryChanged: true, publisherProjectionChanged: true,
} as const;

async function insertObject(objectId: string, kind: 'index' | 'opening_directory', sha256: string): Promise<void> {
  const directory = kind === 'index' ? 'indexes' : 'opening-directories';
  await testDatabase.database.query(`
    insert into workshop_registry_objects (
      object_id, environment, trust_domain, store_identity, kind, pathname,
      canonical_sha256, canonical_byte_length, representation_sha256, representation_byte_length
    ) values ($1, 'preview', 'preview', $2, $3, $4, $5, 64, $5, 64)
  `, [objectId, publicStoreIdentityForEnvironment('preview'), kind, `workshop-static/registry/v1/${directory}/${sha256}.json`, sha256]);
}

/** A planned snapshot of `request` that succeeds `previous`, pinning `directoryObjectId`. */
async function insertSnapshot(input: Readonly<{
  snapshotId: string; requestId: string; generation: number; previous: string | null; directoryObjectId: string | null;
  publisherProjectionChanged?: boolean | null;
}>): Promise<void> {
  const indexObjectId = id(600 + input.generation);
  await insertObject(indexObjectId, 'index', input.generation.toString(16).repeat(64).slice(0, 64));
  await testDatabase.database.query(`
    insert into workshop_registry_snapshots (
      snapshot_id, request_id, previous_snapshot_id, environment, trust_domain, generation,
      source_hash, index_object_id, opening_directory_object_id, expected_current_etag, expected_head_revision,
      publisher_projection_changed
    ) values ($1, $2, $3, 'preview', 'preview', $4, $5, $6, $7, $8, $9, $10)
  `, [
    input.snapshotId, input.requestId, input.previous, input.generation, 'd'.repeat(64), indexObjectId,
    input.directoryObjectId, input.previous === null ? null : `"etag-${input.generation}"`, input.previous === null ? null : input.generation,
    input.publisherProjectionChanged ?? null,
  ]);
}

const fileDatabase = shareWorkshopPGliteDatabaseAcrossFile();

beforeEach(async () => {
  testDatabase = await fileDatabase.reset();
});

describe('Drizzle Registry consumer-cache scope reads', () => {
  it.each([
    {
      request: requests.published,
      // release_published has no release row of its own; its versions come from the package.
      expected: { kind: 'release_published', packageRecordId: own.packageRecordId, packageId: packageIdOf(own) },
    },
    {
      request: requests.yanked,
      expected: {
        kind: 'release_yanked', packageRecordId: own.packageRecordId, packageId: packageIdOf(own), version: '1.0.0',
      },
    },
    { request: requests.profile, expected: { kind: 'publisher_profile_changed', publisherId: PUBLISHER } },
    { request: requests.cards, expected: { kind: 'card_manifests_changed' } },
  ])('projects the scope facts of a stored $request.kind request', async ({ request, expected }) => {
    await seed();

    const read = await inTransaction(transaction => (
      persistence.readConsumerCacheRequests(transaction, [request.requestId])
    ));
    expect(read).toEqual([{ requestId: request.requestId, ...succeeded, ...expected }]);
  });

  it.each([
    { schemaVersion: 1, data: profileDataV1 },
    { schemaVersion: 2, data: profileDataV1 },
    { schemaVersion: 3, data: profileDataV3 },
    { schemaVersion: 4, data: profileDataV3 },
    { schemaVersion: 5, data: profileDataV3 },
  ])('projects the publisher of a stored source v$schemaVersion profile change', async (source) => {
    // The owning codec accepts the literal as that shipped version.
    expect(registrySnapshotPublicationSourceCodec.decode(source).data).toMatchObject({ publisherId: PUBLISHER });
    const stored: RequestFixture = { requestId: id(36), kind: 'publisher_profile_changed', data: {}, source };
    await seed([stored]);

    const read = await inTransaction(transaction => (
      persistence.readConsumerCacheRequests(transaction, [stored.requestId])
    ));
    expect(read).toEqual([{ requestId: stored.requestId, ...succeeded, kind: 'publisher_profile_changed', publisherId: PUBLISHER }]);
  });

  it('reports a changed directory unless the snapshot pins the object its predecessor pinned', async () => {
    await seed();
    const [firstDirectory, secondDirectory] = [id(700), id(701)];
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await insertObject(firstDirectory, 'opening_directory', 'a'.repeat(64));
      await insertObject(secondDirectory, 'opening_directory', 'b'.repeat(64));
      // cards starts the chain, published keeps its directory and yanked replaces it.
      await insertSnapshot({ snapshotId: id(710), requestId: requests.cards.requestId, generation: 1, previous: null, directoryObjectId: firstDirectory });
      await insertSnapshot({ snapshotId: id(711), requestId: requests.published.requestId, generation: 2, previous: id(710), directoryObjectId: firstDirectory });
      await insertSnapshot({ snapshotId: id(712), requestId: requests.yanked.requestId, generation: 3, previous: id(711), directoryObjectId: secondDirectory });
    });

    const read = await inTransaction(transaction => persistence.readConsumerCacheRequests(transaction, [
      requests.cards.requestId, requests.published.requestId, requests.yanked.requestId, requests.profile.requestId,
    ]));
    expect(Object.fromEntries(read.map(request => [request.requestId, request.openingDirectoryChanged]))).toEqual({
      [requests.cards.requestId]: true,
      [requests.published.requestId]: false,
      [requests.yanked.requestId]: true,
      // A request with no snapshot row is unknown.
      [requests.profile.requestId]: true,
    });
  });

  it('reports two absent directory pins as unchanged and a pin appearing or disappearing as changed', async () => {
    await seed();
    const directory = id(700);
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await insertObject(directory, 'opening_directory', 'a'.repeat(64));
      // Historical Indexes pin no directory: cards and published pin none, yanked adds one and profile drops it.
      await insertSnapshot({ snapshotId: id(710), requestId: requests.cards.requestId, generation: 1, previous: null, directoryObjectId: null });
      await insertSnapshot({ snapshotId: id(711), requestId: requests.published.requestId, generation: 2, previous: id(710), directoryObjectId: null });
      await insertSnapshot({ snapshotId: id(712), requestId: requests.yanked.requestId, generation: 3, previous: id(711), directoryObjectId: directory });
      await insertSnapshot({ snapshotId: id(713), requestId: requests.profile.requestId, generation: 4, previous: id(712), directoryObjectId: null });
    });

    const read = await inTransaction(transaction => persistence.readConsumerCacheRequests(transaction, [
      requests.cards.requestId, requests.published.requestId, requests.yanked.requestId, requests.profile.requestId,
    ]));
    expect(Object.fromEntries(read.map(request => [request.requestId, request.openingDirectoryChanged]))).toEqual({
      // A snapshot with no predecessor is unknown, even without a pin.
      [requests.cards.requestId]: true,
      [requests.published.requestId]: false,
      [requests.yanked.requestId]: true,
      [requests.profile.requestId]: true,
    });
  });

  it('reports a changed publisher projection unless the snapshot recorded none', async () => {
    await seed();
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      // A writer that predates the fact leaves it null.
      await insertSnapshot({ snapshotId: id(720), requestId: requests.cards.requestId, generation: 1, previous: null, directoryObjectId: null });
      await insertSnapshot({ snapshotId: id(721), requestId: requests.published.requestId, generation: 2, previous: id(720), directoryObjectId: null, publisherProjectionChanged: false });
      await insertSnapshot({ snapshotId: id(722), requestId: requests.profile.requestId, generation: 3, previous: id(721), directoryObjectId: null, publisherProjectionChanged: true });
    });

    const read = await inTransaction(transaction => persistence.readConsumerCacheRequests(transaction, [
      requests.cards.requestId, requests.published.requestId, requests.profile.requestId, requests.yanked.requestId,
    ]));
    expect(Object.fromEntries(read.map(request => [request.requestId, request.publisherProjectionChanged]))).toEqual({
      [requests.cards.requestId]: true,
      [requests.published.requestId]: false,
      [requests.profile.requestId]: true,
      // A request with no snapshot row is unknown.
      [requests.yanked.requestId]: true,
    });
  });

  it('omits a request that does not exist', async () => {
    await seed();

    const read = await inTransaction(transaction => (
      persistence.readConsumerCacheRequests(transaction, [requests.cards.requestId, id(99)])
    ));
    expect(read.map(request => request.requestId)).toEqual([requests.cards.requestId]);
  });

  it.each([
    ['a profile request whose stored publisher is not a publisher ID', profileChanged(id(34), 'not-a-publisher')],
    ['a publication request whose package row is missing', releasePublished(id(35), id(98))],
  ])('rejects %s as data integrity', async (_case, broken) => {
    await seed([broken]);

    await expect(inTransaction(transaction => (
      persistence.readConsumerCacheRequests(transaction, [broken.requestId])
    ))).rejects.toMatchObject({ code: 'data_integrity' });
  });

  it('reads every environment version of named packages, yanked ones included', async () => {
    await seed();

    const packages = await inTransaction(transaction => persistence.readConsumerCachePackages(transaction, {
      environment: 'preview',
      packageRecordIds: [own.packageRecordId, dlc.packageRecordId],
      publisherIds: [],
    }));
    expect(unordered(packages)).toEqual([
      { packageRecordId: dlc.packageRecordId, packageId: packageIdOf(dlc), versions: ['1.0.0'] },
      { packageRecordId: own.packageRecordId, packageId: packageIdOf(own), versions: ['1.0.0', '1.1.0'] },
    ]);
  });

  it('reads every first-published MOD package of a named publisher, withdrawn ones included', async () => {
    await seed();

    const packages = await inTransaction(transaction => persistence.readConsumerCachePackages(transaction, {
      environment: 'preview',
      packageRecordIds: [],
      publisherIds: [PUBLISHER],
    }));
    expect(unordered(packages).map(({ packageId, versions }) => ({ packageId, versions }))).toEqual([
      { packageId: packageIdOf(own), versions: ['1.0.0', '1.1.0'] },
      { packageId: packageIdOf(sibling), versions: ['1.0.0'] },
      { packageId: packageIdOf(withdrawn), versions: ['1.0.0'] },
    ]);
  });
});
