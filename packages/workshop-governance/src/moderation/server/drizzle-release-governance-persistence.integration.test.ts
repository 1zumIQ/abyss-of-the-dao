import { sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  withReplicaFixtureWrites,
} from '@daoyuan/database/testing/workshop/pglite';
import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import {
  seedWorkshopPackage,
  seedWorkshopPublisherProfile,
} from '@daoyuan/database/testing/workshop/fixtures';

import {
  createDrizzleWorkshopPackageReleaseReadPersistence,
} from './drizzle-release-governance-persistence';

const ids = {
  owner: '019b1022-8a8e-7a86-96e8-3d458ac39d01',
  withdrawnPackage: '019b1022-8a8e-7a86-96e8-3d458ac39d02',
  unpublishedPackage: '019b1022-8a8e-7a86-96e8-3d458ac39d03',
  emptyPublishedPackage: '019b1022-8a8e-7a86-96e8-3d458ac39d04',
  olderRelease: '019b1022-8a8e-7a86-96e8-3d458ac39d05',
  newerRelease: '019b1022-8a8e-7a86-96e8-3d458ac39d06',
  moderator: '019b1022-8a8e-7a86-96e8-3d458ac39d07',
  character: '019b1022-8a8e-7a86-96e8-3d458ac39d0a',
  worldbook: '019b1022-8a8e-7a86-96e8-3d458ac39d0b',
  regex: '019b1022-8a8e-7a86-96e8-3d458ac39d0c',
  replacement: '019b1022-8a8e-7a86-96e8-3d458ac39d0d',
} as const;

const publisherId = `pub_v1_${'d'.repeat(32)}`;
const moderatorPublisherId = `pub_v1_${'e'.repeat(32)}`;
const owner = { publisherId, displayName: 'Snow Studio', username: 'snowstudio' };
const moderator = {
  publisherId: moderatorPublisherId,
  displayName: 'Moderator',
  username: 'moderator',
};
const packageId = `mod:${publisherId}.snow`;
const hash = 'a'.repeat(64);

let testDatabase: WorkshopPGliteTestDatabase;
let database: WorkshopPGliteTestDatabase['database'];

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((workshopDatabase) => (
    workshopDatabase.transaction(operation)
  ));
}

async function seedRelease(input: Readonly<{
  releaseId: string;
  sequence: string;
  version: string;
  yanked: boolean;
}>): Promise<void> {
  const baseId = `019b1022-8a8e-7a86-96e8-3d458ac39e${input.sequence}`;
  const publishedAt = '2026-07-19T01:00:00.123999Z';
  const availabilityUpdatedAt = input.yanked
    ? '2026-07-20T02:00:00.456999Z'
    : publishedAt;
  await database.query(`
    insert into workshop_package_releases (
      release_id, release_publication_id, build_id, package_record_id,
      content_hash, version, display_name, summary, tags, environment,
      manifest_envelope, manifest_hash, manifest_byte_length,
      signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
      published_at, yanked_at,
      yanked_by_profile_id, availability_revision, availability_updated_at
    ) values (
      $1, $2, $3, $4, $5, $6, 'Snow', 'Snow package',
      array[]::text[], 'preview',
      '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb,
      $5, 1, 'Ed25519', 'preview-key', 'preview', $7,
      $8, $9, $10, $11, $12
    )
  `, [
    input.releaseId,
    baseId,
    baseId.replace('9e', '9f'),
    ids.withdrawnPackage,
    hash,
    input.version,
    baseId.replace('9e', 'a5'),
    publishedAt,
    input.yanked ? availabilityUpdatedAt : null,
    input.yanked ? ids.moderator : null,
    input.yanked ? 1 : 0,
    availabilityUpdatedAt,
  ]);
}

const fileDatabase = shareWorkshopPGliteDatabaseAcrossFile();

beforeEach(async () => {
  testDatabase = await fileDatabase.reset();
  database = testDatabase.database;

  await withReplicaFixtureWrites(database, async () => {
    const seededAt = new Date('2026-07-18T00:00:00Z');
    for (const [profileId, account] of [[ids.owner, owner], [ids.moderator, moderator]] as const) {
      await seedWorkshopPublisherProfile(testDatabase, {
        profileId,
        publisherId: account.publisherId,
        lastKnownUsername: account.username,
        lastKnownDisplayName: account.displayName,
        publicProjectionChangedAt: seededAt,
        identitySnapshotObservedAt: seededAt,
        createdAt: seededAt,
        updatedAt: seededAt,
        lastSeenAt: seededAt,
      });
    }
    // Microsecond timestamps the read model truncates to milliseconds.
    const withdrawnAt = sql`'2026-07-20T00:00:00.999999Z'::timestamptz`;
    await seedWorkshopPackage(testDatabase, {
      packageRecordId: ids.withdrawnPackage,
      slug: 'snow',
      ownerProfileId: ids.owner,
      publisherId,
      firstPublishedAt: sql`'2026-07-19T00:00:00.999999Z'::timestamptz`,
      deletedAt: withdrawnAt,
      deletedByProfileId: ids.moderator,
      availabilityRevision: 1,
      availabilityUpdatedAt: withdrawnAt,
      createdAt: seededAt,
      updatedAt: withdrawnAt,
    });
    for (const [packageRecordId, slug, firstPublishedAt] of [
      [ids.unpublishedPackage, 'rain', null],
      [ids.emptyPublishedPackage, 'mist', new Date('2026-07-19T00:00:00Z')],
    ] as const) {
      await seedWorkshopPackage(testDatabase, {
        packageRecordId,
        slug,
        ownerProfileId: ids.owner,
        publisherId,
        firstPublishedAt,
        availabilityUpdatedAt: seededAt,
        createdAt: seededAt,
        updatedAt: seededAt,
      });
    }
    await seedRelease({
      releaseId: ids.olderRelease,
      sequence: '11',
      version: '1.0.0',
      yanked: false,
    });
    await seedRelease({
      releaseId: ids.newerRelease,
      sequence: '21',
      version: '2.0.0',
      yanked: true,
    });
    for (const entryId of [ids.character, ids.worldbook, ids.regex, ids.replacement]) {
      await database.query(
        'insert into workshop_package_entry_identities (entry_id, package_record_id) values ($1, $2)',
        [entryId, ids.withdrawnPackage],
      );
    }
    // The highest available release holds a character, a Worldbook entry and a regex; the yanked
    // newer release holds only the character.
    for (const [releaseId, entryId, kind, ordinal] of [
      [ids.olderRelease, ids.character, 'character', 0],
      [ids.olderRelease, ids.worldbook, 'worldbook', 1],
      [ids.olderRelease, ids.regex, 'regex', 0],
      [ids.newerRelease, ids.character, 'character', 0],
    ] as const) {
      const directory = kind === 'regex' ? 'regex' : `${kind}s`;
      await database.query(`
        insert into workshop_package_release_entries (
          release_id, package_record_id, entry_id, kind, order_group, ordinal,
          archive_path, default_enabled, content_hash, byte_length
        ) values ($1, $2, $3, $4, $5, $6, $7, true, 'hash', 1)
      `, [
        releaseId, ids.withdrawnPackage, entryId, kind,
        kind === 'regex' ? 'regex' : 'worldbook', ordinal,
        `${directory}/entry_${entryId}.json`,
      ]);
    }
    // The highest available release also patches a built-in character in place, which has no
    // Wiki document of its own.
    await database.query(`
      insert into workshop_package_release_entries (
        release_id, package_record_id, entry_id, kind, operation,
        target_owner_id, target_entry_id, archive_path, content_hash, byte_length
      ) values ($1, $2, $3, 'character', 'replace', 'daoyuan.core', $4, $5, 'hash', 1)
    `, [
      ids.olderRelease, ids.withdrawnPackage, ids.replacement,
      'entry_019b1022-8a8e-7a86-96e8-3d458ac39d0e',
      `characters/entry_${ids.replacement}.json`,
    ]);
  });
});

describe('Drizzle Workshop package release governance persistence', () => {
  it('names the work, its publisher and its operators, and paginates exact releases stably', async () => {
    const persistence = createDrizzleWorkshopPackageReleaseReadPersistence();
    const firstPage = await inTransaction((transaction) => (
      persistence.readPackageReleases(transaction, ids.withdrawnPackage, {
        cursor: null,
        limit: 1,
      })
    ));

    expect(firstPage).toEqual({
      package: {
        packageRecordId: ids.withdrawnPackage,
        packageId,
        packageType: 'mod',
        title: 'Snow',
        publisher: owner,
        firstPublishedAt: '2026-07-19T00:00:00.999Z',
        latestVersion: '2.0.0',
        releaseCount: 2,
        wikiEntryCount: 2,
        availability: 'withdrawn',
        availabilityRevision: 1,
        availabilityUpdatedAt: '2026-07-20T00:00:00.999Z',
        unlistedBy: moderator,
      },
      items: [{
        releaseId: ids.newerRelease,
        version: '2.0.0',
        publishedAt: '2026-07-19T01:00:00.123Z',
        availability: 'yanked',
        availabilityRevision: 1,
        availabilityUpdatedAt: '2026-07-20T02:00:00.456Z',
        withdrawnBy: moderator,
      }],
      nextCursor: {
        publishedAt: '2026-07-19T01:00:00.123Z',
        releaseId: ids.newerRelease,
      },
    });

    const secondPage = await inTransaction((transaction) => (
      persistence.readPackageReleases(transaction, ids.withdrawnPackage, {
        cursor: firstPage!.nextCursor,
        limit: 1,
      })
    ));
    expect(secondPage?.items).toEqual([{
      releaseId: ids.olderRelease,
      version: '1.0.0',
      publishedAt: '2026-07-19T01:00:00.123Z',
      availability: 'available',
      availabilityRevision: 0,
      availabilityUpdatedAt: '2026-07-19T01:00:00.123Z',
      withdrawnBy: null,
    }]);
    expect(secondPage?.nextCursor).toBeNull();
  });

  it('heads a work without its versions and counts the Wiki entries the highest available release adds', async () => {
    const persistence = createDrizzleWorkshopPackageReleaseReadPersistence();
    const read = () => inTransaction((transaction) => (
      persistence.readPackage(transaction, ids.withdrawnPackage)
    ));
    await expect(read()).resolves.toMatchObject({
      packageRecordId: ids.withdrawnPackage,
      latestVersion: '2.0.0',
      releaseCount: 2,
      wikiEntryCount: 2,
    });

    // Restoring the newer release makes it the one the Wiki entries tab lists.
    await withReplicaFixtureWrites(database, () => database.query(`
      update workshop_package_releases
      set yanked_at = null, yanked_by_profile_id = null, availability_revision = 2
      where release_id = $1
    `, [ids.newerRelease]));
    await expect(read()).resolves.toMatchObject({ wikiEntryCount: 1 });

    // With every release withdrawn there is nothing to list.
    await withReplicaFixtureWrites(database, () => database.query(`
      update workshop_package_releases
      set yanked_at = availability_updated_at, yanked_by_profile_id = $1, availability_revision = 1
      where package_record_id = $2
    `, [ids.moderator, ids.withdrawnPackage]));
    await expect(read()).resolves.toMatchObject({ wikiEntryCount: 0 });
  });

  it('resolves a published package ID to its record and nothing else', async () => {
    const persistence = createDrizzleWorkshopPackageReleaseReadPersistence();
    await expect(inTransaction((transaction) => (
      persistence.findPackageRecordId(transaction, packageId)
    ))).resolves.toBe(ids.withdrawnPackage);
    await expect(inTransaction((transaction) => (
      persistence.findPackageRecordId(transaction, `mod:${publisherId}.rain`)
    ))).resolves.toBeNull();
    await expect(inTransaction((transaction) => (
      persistence.findPackageRecordId(transaction, `mod:${publisherId}.absent`)
    ))).resolves.toBeNull();
  });

  it.each([
    ['missing', '019b1022-8a8e-7a86-96e8-3d458ac39d09'],
    ['unpublished', ids.unpublishedPackage],
    ['published without a release row', ids.emptyPublishedPackage],
  ])('returns null for a %s package', async (_label, packageRecordId) => {
    const persistence = createDrizzleWorkshopPackageReleaseReadPersistence();
    await expect(inTransaction((transaction) => (
      persistence.readPackageReleases(transaction, packageRecordId, {
        cursor: null,
        limit: 50,
      })
    ))).resolves.toBeNull();
  });
});
