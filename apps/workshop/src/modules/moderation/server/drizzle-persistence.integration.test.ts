import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import {
  workshopModerationAuditCodec,
} from '@/modules/moderation/domain';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

import { createDrizzleWorkshopPackageGovernancePersistence } from './drizzle-governance-persistence';
import { createDrizzleWorkshopModerationPersistence } from './drizzle-persistence';
import { createWorkshopPackageGovernanceService } from './governance-service';
import { createWorkshopModerationService } from './service';

const ids = {
  owner: '019b1022-8a8e-7a86-96e8-3d458ac39101',
  moderator: '019b1022-8a8e-7a86-96e8-3d458ac39102',
  roleGrant: '019b1022-8a8e-7a86-96e8-3d458ac39103',
  publishedPackage: '019b1022-8a8e-7a86-96e8-3d458ac39104',
  unpublishedPackage: '019b1022-8a8e-7a86-96e8-3d458ac39105',
  markerOnlyPackage: '019b1022-8a8e-7a86-96e8-3d458ac3910f',
  release: '019b1022-8a8e-7a86-96e8-3d458ac39106',
  publication: '019b1022-8a8e-7a86-96e8-3d458ac39107',
  build: '019b1022-8a8e-7a86-96e8-3d458ac39108',
  decision: '019b1022-8a8e-7a86-96e8-3d458ac39109',
  submission: '019b1022-8a8e-7a86-96e8-3d458ac3910a',
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac3910b',
  snapshot: '019b1022-8a8e-7a86-96e8-3d458ac3910c',
  validationRun: '019b1022-8a8e-7a86-96e8-3d458ac3910d',
  artifactObject: '019b1022-8a8e-7a86-96e8-3d458ac3910e',
  auditDeleteOne: '019b1022-8a8e-7a86-96e8-3d458ac39111',
  auditDeleteTwo: '019b1022-8a8e-7a86-96e8-3d458ac39112',
  auditRestoreOne: '019b1022-8a8e-7a86-96e8-3d458ac39113',
  auditRestoreTwo: '019b1022-8a8e-7a86-96e8-3d458ac39114',
  auditExtra: '019b1022-8a8e-7a86-96e8-3d458ac39115',
  dlcPackage: '019b1022-8a8e-7a86-96e8-3d458ac39116',
  dlcRelease: '019b1022-8a8e-7a86-96e8-3d458ac39117',
  dlcPublication: '019b1022-8a8e-7a86-96e8-3d458ac39118',
  dlcBuild: '019b1022-8a8e-7a86-96e8-3d458ac39119',
  dlcDecision: '019b1022-8a8e-7a86-96e8-3d458ac3911a',
  dlcSubmission: '019b1022-8a8e-7a86-96e8-3d458ac3911b',
  dlcWorkItem: '019b1022-8a8e-7a86-96e8-3d458ac3911c',
  dlcSnapshot: '019b1022-8a8e-7a86-96e8-3d458ac3911d',
  dlcValidationRun: '019b1022-8a8e-7a86-96e8-3d458ac3911e',
  dlcArtifactObject: '019b1022-8a8e-7a86-96e8-3d458ac3911f',
} as const;

const ownerPublisherId = `pub_v1_${'a'.repeat(32)}`;
const moderatorPublisherId = `pub_v1_${'b'.repeat(32)}`;
const packageId = `mod:${ownerPublisherId}.snow`;
const dlcPackageId = 'dlc:daoyuan.official';
const hash = 'a'.repeat(64);

const moderator: WorkshopActor = {
  profileId: ids.moderator,
  publisherId: moderatorPublisherId,
  status: 'active',
  roles: ['moderator'],
};
const ordinaryPublisher: WorkshopActor = {
  ...moderator,
  roles: [],
};
const bannedModerator: WorkshopActor = {
  ...moderator,
  status: 'banned',
};

let testDatabase: WorkshopPGliteTestDatabase;
let database: WorkshopPGliteTestDatabase['database'];
let generatedAuditIds: string[];
let observedTimes: Date[];

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((workshopDatabase) => workshopDatabase.transaction(operation));
}

function moderation() {
  return createWorkshopModerationService(
    createDrizzleWorkshopModerationPersistence(),
    () => generatedAuditIds.shift() ?? ids.auditExtra,
    () => observedTimes.shift() ?? new Date('2026-07-19T06:00:00.000Z'),
  );
}

function deleteCommand(
  packageRecordId: string = ids.publishedPackage,
  reason = 'Policy violation',
  expectedDeletedAt: string | null = null,
  expectedUpdatedAt = '2026-07-19T00:00:00.000Z',
) {
  return {
    schemaVersion: 1 as const,
    data: { packageRecordId, expectedDeletedAt, expectedUpdatedAt, reason },
  };
}

function restoreCommand(
  expectedDeletedAt: string | null,
  reason = 'Appeal accepted',
  expectedUpdatedAt = expectedDeletedAt ?? '2026-07-19T00:00:00.000Z',
) {
  return {
    schemaVersion: 1 as const,
    data: {
      packageRecordId: ids.publishedPackage,
      expectedDeletedAt,
      expectedUpdatedAt,
      reason,
    },
  };
}

async function readPackage() {
  const result = await database.query<{
    deleted_at: Date | null;
    deleted_by_profile_id: string | null;
  }>(`
    select deleted_at, deleted_by_profile_id
    from workshop_packages
    where package_record_id = $1
  `, [ids.publishedPackage], { rowMode: 'object' });
  return result.rows[0]!;
}

async function readAudits() {
  const result = await database.query<{
    event_type: string;
    actor_profile_id: string;
    details_envelope: unknown;
  }>(`
    select event_type, actor_profile_id, details_envelope
    from workshop_package_audit_events
    where package_record_id = $1
    order by occurred_at, event_id
  `, [ids.publishedPackage], { rowMode: 'object' });
  return result.rows;
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  database = testDatabase.database;
  generatedAuditIds = [
    ids.auditDeleteOne,
    ids.auditDeleteTwo,
    ids.auditRestoreOne,
    ids.auditRestoreTwo,
  ];
  observedTimes = [
    new Date('2026-07-19T01:00:00.000Z'),
    new Date('2026-07-19T02:00:00.000Z'),
    new Date('2026-07-19T03:00:00.000Z'),
    new Date('2026-07-19T04:00:00.000Z'),
  ];

  await database.exec('set session_replication_role = replica');
  try {
    await database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name
      ) values
        ($1, $2, $3, 'owner', 'Owner'),
        ($4, $5, $6, 'moderator', 'Moderator')
    `, [
      ids.owner,
      `dsk_v1_${'a'.repeat(64)}`,
      ownerPublisherId,
      ids.moderator,
      `dsk_v1_${'b'.repeat(64)}`,
      moderatorPublisherId,
    ]);
    await database.query(`
      insert into workshop_profile_usage (profile_id) values ($1), ($2)
    `, [ids.owner, ids.moderator]);
    await database.query(`
      insert into workshop_role_grants (
        role_grant_id, profile_id, role, grant_source, granted_by_profile_id
      ) values ($1, $2, 'moderator', 'admin', $2)
    `, [ids.roleGrant, ids.moderator]);
    await database.query(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id,
        created_by_profile_id, first_published_at, created_at, updated_at
      ) values
        ($1, 'mod', 'snow', $2, $3, $2,
          '2026-07-19T00:00:00Z', '2026-07-19T00:00:00Z', '2026-07-19T00:00:00Z'),
        ($4, 'mod', 'rain', $2, $3, $2,
          null, '2026-07-19T00:00:00Z', '2026-07-19T00:00:00Z'),
        ($5, 'mod', 'mist', $2, $3, $2,
          '2026-07-19T00:00:00Z', '2026-07-19T00:00:00Z', '2026-07-19T00:00:00Z'),
        ($6, 'dlc', 'official', null, null, $2,
          '2026-07-19T01:00:00Z', '2026-07-19T01:00:00Z', '2026-07-19T01:00:00Z')
    `, [
      ids.publishedPackage,
      ids.owner,
      ownerPublisherId,
      ids.unpublishedPackage,
      ids.markerOnlyPackage,
      ids.dlcPackage,
    ]);
    await database.query(`
      insert into workshop_package_releases (
        release_id, release_publication_id, build_id, approval_decision_id,
        submission_id, package_record_id, work_item_id, snapshot_id,
        snapshot_hash, validation_run_id, ruleset_version, ruleset_manifest_hash,
        report_hash, content_hash, package_id, version, display_name, summary, environment,
        build_plan_envelope, build_plan_hash, build_envelope, build_hash,
        build_profile_hash, authoring_snapshot_hash, manifest_envelope,
        manifest_hash, manifest_byte_length, signature_algorithm, signing_key_id,
        trust_domain, artifact_object_id, artifact_store_identity,
        artifact_pathname, artifact_url, artifact_download_url, artifact_etag,
        artifact_sha256, artifact_byte_length, artifact_content_type, published_at
      ) values (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'rules-v1', $9,
        $9, $9, $11, '1.0.0', 'Snow', 'Snow package', 'preview',
        '{"schemaVersion":2,"data":{"configuration":"configured"}}'::jsonb,
        $9, '{"schemaVersion":1,"data":{}}'::jsonb, $9, $9, $9,
        '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb,
        $9, 1, 'Ed25519', 'preview-key', 'preview', $12,
        'workshop-preview-blob-public', $13,
        'https://public.example/artifact',
        'https://public.example/artifact?download=1', 'artifact-etag',
        $9, 1, 'application/vnd.daoyuan.dymod+zip', '2026-07-19T00:00:00Z'
      )
    `, [
      ids.release,
      ids.publication,
      ids.build,
      ids.decision,
      ids.submission,
      ids.publishedPackage,
      ids.workItem,
      ids.snapshot,
      hash,
      ids.validationRun,
      packageId,
      ids.artifactObject,
      `packages/${ids.publishedPackage}/releases/1.0.0/artifact.dymod`,
    ]);
    await database.query(`
      insert into workshop_package_releases (
        release_id, release_publication_id, build_id, approval_decision_id,
        submission_id, package_record_id, work_item_id, snapshot_id,
        snapshot_hash, validation_run_id, ruleset_version, ruleset_manifest_hash,
        report_hash, content_hash, package_id, version, display_name, summary, environment,
        build_plan_envelope, build_plan_hash, build_envelope, build_hash,
        build_profile_hash, authoring_snapshot_hash, manifest_envelope,
        manifest_hash, manifest_byte_length, signature_algorithm, signing_key_id,
        trust_domain, artifact_object_id, artifact_store_identity,
        artifact_pathname, artifact_url, artifact_download_url, artifact_etag,
        artifact_sha256, artifact_byte_length, artifact_content_type, published_at
      ) values (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'rules-v1', $9,
        $9, $9, $11, '2.0.0', 'Official', 'Official package', 'preview',
        '{"schemaVersion":2,"data":{"configuration":"configured"}}'::jsonb,
        $9, '{"schemaVersion":1,"data":{}}'::jsonb, $9, $9, $9,
        '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb,
        $9, 1, 'Ed25519', 'preview-key', 'preview', $12,
        'workshop-preview-blob-public', $13,
        'https://public.example/dlc-artifact',
        'https://public.example/dlc-artifact?download=1', 'dlc-artifact-etag',
        $9, 1, 'application/vnd.daoyuan.dymod+zip', '2026-07-19T01:00:00Z'
      )
    `, [
      ids.dlcRelease,
      ids.dlcPublication,
      ids.dlcBuild,
      ids.dlcDecision,
      ids.dlcSubmission,
      ids.dlcPackage,
      ids.dlcWorkItem,
      ids.dlcSnapshot,
      hash,
      ids.dlcValidationRun,
      dlcPackageId,
      ids.dlcArtifactObject,
      `packages/${ids.dlcPackage}/releases/2.0.0/artifact.dymod`,
    ]);
  } finally {
    await database.exec('set session_replication_role = origin');
  }
});

afterEach(async () => {
  await testDatabase.close();
});

describe('Drizzle Workshop moderation persistence', () => {
  it('paginates MOD and ownerless DLC governance while preserving moderation CAS', async () => {
    const governance = createWorkshopPackageGovernanceService(
      createDrizzleWorkshopPackageGovernancePersistence(),
    );
    const firstPage = await inTransaction((transaction) => (
      governance.listPublishedPackages(moderator, transaction, {
        packageType: 'all',
        deletion: 'all',
        cursor: null,
        limit: 1,
      })
    ));
    expect(firstPage).toMatchObject({
      items: [{
        packageRecordId: ids.dlcPackage,
        packageId: dlcPackageId,
        packageType: 'dlc',
        ownerPublisherId: null,
        latestRelease: { version: '2.0.0' },
      }],
    });
    expect(firstPage.nextCursor).not.toBeNull();
    const secondPage = await inTransaction((transaction) => (
      governance.listPublishedPackages({ ...moderator, roles: ['admin'] }, transaction, {
        packageType: 'all',
        deletion: 'all',
        cursor: firstPage.nextCursor,
        limit: 1,
      })
    ));
    expect(secondPage.items).toEqual([
      expect.objectContaining({
        packageRecordId: ids.publishedPackage,
        packageType: 'mod',
        ownerPublisherId,
      }),
    ]);

    const moderationService = moderation();
    const dlc = firstPage.items[0]!;
    const deleted = await inTransaction((transaction) => (
      moderationService.softDeletePackage(moderator, transaction, {
        schemaVersion: 1,
        data: {
          packageRecordId: dlc.packageRecordId,
          expectedDeletedAt: dlc.deletedAt,
          expectedUpdatedAt: dlc.updatedAt,
          reason: 'Official content maintenance',
        },
      })
    ));
    const deletedOnly = await inTransaction((transaction) => (
      governance.listPublishedPackages(moderator, transaction, {
        packageType: 'dlc',
        deletion: 'deleted',
        cursor: null,
        limit: 10,
      })
    ));
    expect(deletedOnly.items).toEqual([
      expect.objectContaining({
        packageRecordId: ids.dlcPackage,
        deletedAt: deleted.value.deletedAt,
      }),
    ]);

    const restored = await inTransaction((transaction) => (
      moderationService.restorePackage(moderator, transaction, {
        schemaVersion: 1,
        data: {
          packageRecordId: ids.dlcPackage,
          expectedDeletedAt: deleted.value.deletedAt,
          expectedUpdatedAt: deleted.value.updatedAt,
          reason: 'Official content restored',
        },
      })
    ));
    expect(restored.value.deletedAt).toBeNull();
    await expect(inTransaction((transaction) => (
      moderationService.softDeletePackage(moderator, transaction, {
        schemaVersion: 1,
        data: {
          packageRecordId: ids.dlcPackage,
          expectedDeletedAt: null,
          expectedUpdatedAt: dlc.updatedAt,
          reason: 'Stale moderation state',
        },
      })
    ))).rejects.toMatchObject({ code: 'PACKAGE_STATE_CONFLICT' });
  });

  it('soft-deletes and restores a published package with canonical audit history', async () => {
    const service = moderation();
    const deleted = await inTransaction((transaction) => service.softDeletePackage(
      moderator,
      transaction,
      deleteCommand(),
    ));
    expect(deleted).toMatchObject({
      changed: true,
      value: {
        packageRecordId: ids.publishedPackage,
        packageId,
        deletedAt: '2026-07-19T01:00:00.000Z',
        deletedByProfileId: ids.moderator,
      },
    });

    const repeatedDelete = await inTransaction((transaction) => service.softDeletePackage(
      moderator,
      transaction,
      deleteCommand(
        ids.publishedPackage,
        'Policy violation',
        deleted.value.deletedAt,
        deleted.value.updatedAt,
      ),
    ));
    expect(repeatedDelete.changed).toBe(false);

    const restored = await inTransaction((transaction) => service.restorePackage(
      moderator,
      transaction,
      restoreCommand(deleted.value.deletedAt!),
    ));
    expect(restored).toMatchObject({
      changed: true,
      value: { deletedAt: null, deletedByProfileId: null },
    });
    const repeatedRestore = await inTransaction((transaction) => service.restorePackage(
      moderator,
      transaction,
      restoreCommand(null, 'Appeal accepted', restored.value.updatedAt),
    ));
    expect(repeatedRestore.changed).toBe(false);

    expect(await readPackage()).toEqual({
      deleted_at: null,
      deleted_by_profile_id: null,
    });
    const audits = await readAudits();
    expect(audits).toHaveLength(2);
    expect(audits.map(({ event_type }) => event_type)).toEqual([
      'package_soft_deleted',
      'package_restored',
    ]);
    expect(audits.every(({ actor_profile_id }) => actor_profile_id === ids.moderator))
      .toBe(true);
    expect(audits.map(({ details_envelope }) => (
      workshopModerationAuditCodec.decode(details_envelope).data
    ))).toEqual([
      {
        action: 'soft_delete',
        actor: { profileId: ids.moderator },
        target: { packageRecordId: ids.publishedPackage, packageId },
        before: { deletedAt: null, deletedByProfileId: null },
        after: {
          deletedAt: '2026-07-19T01:00:00.000Z',
          deletedByProfileId: ids.moderator,
        },
        reason: 'Policy violation',
      },
      {
        action: 'restore',
        actor: { profileId: ids.moderator },
        target: { packageRecordId: ids.publishedPackage, packageId },
        before: {
          deletedAt: '2026-07-19T01:00:00.000Z',
          deletedByProfileId: ids.moderator,
        },
        after: { deletedAt: null, deletedByProfileId: null },
        reason: 'Appeal accepted',
      },
    ]);
    await expect(database.query<{ count: number }>(`
      select count(*)::int as count from workshop_package_releases
      where package_record_id = $1
    `, [ids.publishedPackage], { rowMode: 'object' })).resolves.toMatchObject({
      rows: [{ count: 1 }],
    });
  });

  it('uses the exact deletion timestamp as a restore CAS token', async () => {
    const service = moderation();
    await inTransaction((transaction) => service.softDeletePackage(
      moderator,
      transaction,
      deleteCommand(),
    ));
    await expect(inTransaction((transaction) => service.restorePackage(
      moderator,
      transaction,
      restoreCommand('2026-07-19T00:59:59.000Z'),
    ))).rejects.toMatchObject({ code: 'PACKAGE_STATE_CONFLICT' });
    expect((await readPackage()).deleted_by_profile_id).toBe(ids.moderator);
    expect(await readAudits()).toHaveLength(1);
  });

  it('rejects a stale restore token after a delete-restore-delete ABA sequence', async () => {
    observedTimes = Array.from(
      { length: 3 },
      () => new Date('2026-07-19T01:00:00.000Z'),
    );
    const service = moderation();
    const firstDelete = await inTransaction((transaction) => service.softDeletePackage(
      moderator,
      transaction,
      deleteCommand(),
    ));
    const restored = await inTransaction((transaction) => service.restorePackage(
      moderator,
      transaction,
      restoreCommand(firstDelete.value.deletedAt!),
    ));
    const secondDelete = await inTransaction((transaction) => service.softDeletePackage(
      moderator,
      transaction,
      deleteCommand(
        ids.publishedPackage,
        'Policy violation',
        null,
        restored.value.updatedAt,
      ),
    ));

    expect(Date.parse(secondDelete.value.deletedAt!)).toBeGreaterThan(
      Date.parse(firstDelete.value.deletedAt!),
    );
    await expect(inTransaction((transaction) => service.restorePackage(
      moderator,
      transaction,
      restoreCommand(firstDelete.value.deletedAt!),
    ))).rejects.toMatchObject({ code: 'PACKAGE_STATE_CONFLICT' });
    expect((await readPackage()).deleted_at?.toISOString()).toBe(
      secondDelete.value.deletedAt,
    );
    expect(await readAudits()).toHaveLength(3);
  });

  it('rejects a stale active token after a delete-restore ABA sequence', async () => {
    const service = moderation();
    const staleDelete = deleteCommand();
    const deleted = await inTransaction((transaction) => service.softDeletePackage(
      moderator,
      transaction,
      staleDelete,
    ));
    await inTransaction((transaction) => service.restorePackage(
      moderator,
      transaction,
      restoreCommand(deleted.value.deletedAt!, 'Appeal accepted', deleted.value.updatedAt),
    ));

    await expect(inTransaction((transaction) => service.softDeletePackage(
      moderator,
      transaction,
      staleDelete,
    ))).rejects.toMatchObject({ code: 'PACKAGE_STATE_CONFLICT' });
    expect((await readPackage()).deleted_at).toBeNull();
    expect(await readAudits()).toHaveLength(2);
  });

  it('serializes concurrent deletes into one change and one CAS conflict', async () => {
    const service = moderation();
    const outcomes = await Promise.allSettled([
      inTransaction((transaction) => service.softDeletePackage(
        moderator,
        transaction,
        deleteCommand(ids.publishedPackage, 'First report'),
      )),
      inTransaction((transaction) => service.softDeletePackage(
        moderator,
        transaction,
        deleteCommand(ids.publishedPackage, 'Second report'),
      )),
    ]);
    expect(outcomes.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    const rejected = outcomes.find(({ status }) => status === 'rejected');
    expect(rejected).toMatchObject({
      status: 'rejected',
      reason: { code: 'PACKAGE_STATE_CONFLICT' },
    });
    expect(await readAudits()).toHaveLength(1);
  });

  it('rolls back the package transition when the audit insert cannot commit', async () => {
    const existingDetails = workshopModerationAuditCodec.encode({
      action: 'soft_delete',
      actor: { profileId: ids.moderator },
      target: { packageRecordId: ids.publishedPackage, packageId },
      before: { deletedAt: null, deletedByProfileId: null },
      after: {
        deletedAt: '2026-07-19T00:00:00.001Z',
        deletedByProfileId: ids.moderator,
      },
      reason: 'Existing audit identity',
    });
    await database.query(`
      insert into workshop_package_audit_events (
        event_id, package_record_id, event_type, actor_profile_id,
        details_envelope, occurred_at
      ) values ($1, $2, 'seed_collision', $3, $4::jsonb, '2026-07-19T00:00:00Z')
    `, [
      ids.auditDeleteOne,
      ids.publishedPackage,
      ids.moderator,
      JSON.stringify(existingDetails),
    ]);

    await expect(inTransaction((transaction) => moderation().softDeletePackage(
      moderator,
      transaction,
      deleteCommand(),
    ))).rejects.toBeDefined();
    expect(await readPackage()).toEqual({
      deleted_at: null,
      deleted_by_profile_id: null,
    });
    expect(await readAudits()).toHaveLength(1);
  });

  it('hides unpublished, missing, and unauthorized packages without auditing', async () => {
    const service = moderation();
    const attempts = [
      () => inTransaction((transaction) => service.softDeletePackage(
        moderator,
        transaction,
        deleteCommand(ids.unpublishedPackage),
      )),
      () => inTransaction((transaction) => service.softDeletePackage(
        moderator,
        transaction,
        deleteCommand(ids.markerOnlyPackage),
      )),
      () => inTransaction((transaction) => service.softDeletePackage(
        moderator,
        transaction,
        deleteCommand('019b1022-8a8e-7a86-96e8-3d458ac39999'),
      )),
      () => inTransaction((transaction) => service.softDeletePackage(
        ordinaryPublisher,
        transaction,
        deleteCommand(),
      )),
      () => inTransaction((transaction) => service.softDeletePackage(
        bannedModerator,
        transaction,
        deleteCommand(),
      )),
    ];
    for (const attempt of attempts) {
      await expect(attempt()).rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
    }
    expect(await readAudits()).toHaveLength(0);
    expect((await readPackage()).deleted_at).toBeNull();
  });
});
