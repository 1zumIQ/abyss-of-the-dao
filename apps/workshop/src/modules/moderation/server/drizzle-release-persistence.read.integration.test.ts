import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

import {
  createDrizzleWorkshopPackageReleaseReadPersistence,
} from './drizzle-release-persistence';

const ids = {
  owner: '019b1022-8a8e-7a86-96e8-3d458ac39d01',
  withdrawnPackage: '019b1022-8a8e-7a86-96e8-3d458ac39d02',
  unpublishedPackage: '019b1022-8a8e-7a86-96e8-3d458ac39d03',
  emptyPublishedPackage: '019b1022-8a8e-7a86-96e8-3d458ac39d04',
  olderRelease: '019b1022-8a8e-7a86-96e8-3d458ac39d05',
  newerRelease: '019b1022-8a8e-7a86-96e8-3d458ac39d06',
} as const;

const publisherId = `pub_v1_${'d'.repeat(32)}`;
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
      release_id, release_publication_id, build_id, approval_decision_id,
      submission_id, package_record_id, work_item_id, snapshot_id,
      snapshot_hash, validation_run_id, ruleset_version, ruleset_manifest_hash,
      report_hash, content_hash, package_id, version, display_name, summary,
      environment, build_plan_envelope, build_plan_hash, build_envelope,
      build_hash, build_profile_hash, authoring_snapshot_hash,
      manifest_envelope, manifest_hash, manifest_byte_length,
      signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
      artifact_store_identity, artifact_pathname, artifact_url,
      artifact_download_url, artifact_etag, artifact_sha256,
      artifact_byte_length, artifact_content_type, published_at, yanked_at,
      yanked_by_profile_id, availability_revision, availability_updated_at
    ) values (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
      'rules-v1', $9, $9, $9, $11, $12, 'Snow', 'Snow package', 'preview',
      '{"schemaVersion":2,"data":{"configuration":"configured"}}'::jsonb,
      $9, '{"schemaVersion":1,"data":{}}'::jsonb, $9, $9, $9,
      '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb,
      $9, 1, 'Ed25519', 'preview-key', 'preview', $13,
      'workshop-preview-blob-public', $14,
      'https://public.example/artifact',
      'https://public.example/artifact?download=1', 'artifact-etag',
      $9, 1, 'application/vnd.daoyuan.dymod+zip', $15, $16, $17, $18, $19
    )
  `, [
    input.releaseId,
    baseId,
    baseId.replace('9e', '9f'),
    baseId.replace('9e', 'a0'),
    baseId.replace('9e', 'a1'),
    ids.withdrawnPackage,
    baseId.replace('9e', 'a2'),
    baseId.replace('9e', 'a3'),
    hash,
    baseId.replace('9e', 'a4'),
    packageId,
    input.version,
    baseId.replace('9e', 'a5'),
    `packages/${ids.withdrawnPackage}/releases/${input.version}/artifact.dymod`,
    publishedAt,
    input.yanked ? availabilityUpdatedAt : null,
    input.yanked ? ids.owner : null,
    input.yanked ? 1 : 0,
    availabilityUpdatedAt,
  ]);
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  database = testDatabase.database;

  await database.exec('set session_replication_role = replica');
  try {
    await database.query(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id,
        created_by_profile_id, first_published_at, deleted_at,
        deleted_by_profile_id, availability_revision,
        availability_updated_at, created_at, updated_at
      ) values
        ($1, 'mod', 'snow', $2, $3, $2,
          '2026-07-19T00:00:00.999999Z', '2026-07-20T00:00:00.999999Z',
          $2, 1, '2026-07-20T00:00:00.999999Z',
          '2026-07-18T00:00:00Z', '2026-07-20T00:00:00.999999Z'),
        ($4, 'mod', 'rain', $2, $3, $2,
          null, null, null, 0, '2026-07-18T00:00:00Z',
          '2026-07-18T00:00:00Z', '2026-07-18T00:00:00Z'),
        ($5, 'mod', 'mist', $2, $3, $2,
          '2026-07-19T00:00:00Z', null, null, 0,
          '2026-07-18T00:00:00Z', '2026-07-18T00:00:00Z',
          '2026-07-18T00:00:00Z')
    `, [
      ids.withdrawnPackage,
      ids.owner,
      publisherId,
      ids.unpublishedPackage,
      ids.emptyPublishedPackage,
    ]);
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
  } finally {
    await database.exec('set session_replication_role = origin');
  }
});

afterEach(async () => {
  await testDatabase.close();
});

describe('Drizzle Workshop package release governance persistence', () => {
  it('returns withdrawn package context and paginates exact releases stably', async () => {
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
        ownerPublisherId: publisherId,
        firstPublishedAt: '2026-07-19T00:00:00.999Z',
        availability: 'withdrawn',
        availabilityRevision: 1,
        availabilityUpdatedAt: '2026-07-20T00:00:00.999Z',
      },
      items: [{
        releaseId: ids.newerRelease,
        version: '2.0.0',
        publishedAt: '2026-07-19T01:00:00.123Z',
        availability: 'yanked',
        availabilityRevision: 1,
        availabilityUpdatedAt: '2026-07-20T02:00:00.456Z',
        yankedAt: '2026-07-20T02:00:00.456Z',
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
      yankedAt: null,
    }]);
    expect(secondPage?.nextCursor).toBeNull();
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
