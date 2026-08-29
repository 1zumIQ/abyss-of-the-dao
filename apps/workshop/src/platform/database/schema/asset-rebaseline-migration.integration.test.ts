import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { describe, expect, it } from 'vitest';

import {
  readWorkshopMigrationPlan,
  workshopMigrationsFolder,
  type WorkshopMigration,
} from '../../../../tooling/database/migration-contract';

const profileId = '01890d57-02d8-7cc1-98a1-123456789a01';
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789a02';
const workItemId = '01890d57-02d8-7cc1-98a1-123456789a03';
const draftId = '01890d57-02d8-7cc1-98a1-123456789a04';
const plannedIntentId = '01890d57-02d8-7cc1-98a1-123456789a05';
const plannedObjectId = '01890d57-02d8-7cc1-98a1-123456789a06';
const attachedIntentId = '01890d57-02d8-7cc1-98a1-123456789a07';
const attachedObjectId = '01890d57-02d8-7cc1-98a1-123456789a08';
const attachedAssetId = '01890d57-02d8-7cc1-98a1-123456789a09';
const orphanIntentId = '01890d57-02d8-7cc1-98a1-123456789a0a';
const orphanObjectId = '01890d57-02d8-7cc1-98a1-123456789a0b';
const deletedIntentId = '01890d57-02d8-7cc1-98a1-123456789a0c';
const deletedObjectId = '01890d57-02d8-7cc1-98a1-123456789a0d';
const submissionId = '01890d57-02d8-7cc1-98a1-123456789a0e';
const publicationObjectId = '01890d57-02d8-7cc1-98a1-123456789a0f';
const publicationId = '01890d57-02d8-7cc1-98a1-123456789a10';
const snapshotId = '01890d57-02d8-7cc1-98a1-123456789a11';
const publicationCleanupOutboxId = '01890d57-02d8-7cc1-98a1-123456789a12';
const publicationCleanupBatchId = '01890d57-02d8-7cc1-98a1-123456789a13';
const plannedGcOutboxId = '01890d57-02d8-7cc1-98a1-123456789a14';
const orphanGcOutboxId = '01890d57-02d8-7cc1-98a1-123456789a15';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const headroomBytes = 8_388_608;

function assetPath(privateObjectId: string, sha256: string): string {
  return `packages/${packageRecordId}/drafts/${draftId}/assets/${privateObjectId}/${sha256}.webp`;
}

async function applyMigration(
  database: PGlite,
  migration: WorkshopMigration,
  setup?: () => Promise<void>,
): Promise<void> {
  await database.exec('begin');
  try {
    await setup?.();
    for (const statement of migration.statements) {
      await database.exec(statement);
    }
    await database.exec('commit');
  } catch (error) {
    await database.exec('rollback');
    throw error;
  }
}

async function applyHistoricalBaseline(database: PGlite) {
  const plan = readWorkshopMigrationPlan();
  for (const migration of plan.slice(0, 2)) {
    await applyMigration(database, migration);
  }
  return plan[2]!;
}

const rawProofTableSql = `
  create temporary table workshop_asset_rebaseline_raw_absence (
    upload_intent_id uuid primary key,
    environment workshop_blob_environment not null,
    pathname text not null,
    unique (environment, pathname)
  );
`;

async function stageExactRawProof(database: PGlite): Promise<void> {
  await database.exec(`
    ${rawProofTableSql}
    insert into workshop_asset_rebaseline_raw_absence (
      upload_intent_id, environment, pathname
    )
    select upload_intent_id, environment, quarantine_pathname
    from workshop_image_upload_intents;
  `);
}

async function stageExactGcOutbox(database: PGlite): Promise<void> {
  await database.exec(`
    create temporary table workshop_asset_rebaseline_gc_outbox (
      private_object_id uuid primary key,
      outbox_id uuid not null unique
    );
    insert into workshop_asset_rebaseline_gc_outbox (
      private_object_id, outbox_id
    ) values
      ('${plannedObjectId}', '${plannedGcOutboxId}'),
      ('${orphanObjectId}', '${orphanGcOutboxId}');
  `);
}

async function seedHistoricalAssets(database: PGlite): Promise<void> {
  const plannedSha = '1'.repeat(64);
  const attachedSha = '2'.repeat(64);
  const orphanSha = '3'.repeat(64);
  const deletedSha = '4'.repeat(64);
  await database.exec(`
    insert into workshop_publisher_profiles (
      profile_id, discord_subject_key, publisher_id,
      last_known_username, last_known_display_name
    ) values (
      '${profileId}', 'dsk_v1_${'b'.repeat(64)}', '${publisherId}', 'snow', 'Snow'
    );
    insert into workshop_profile_usage (profile_id) values ('${profileId}');
    insert into workshop_packages (
      package_record_id, type, slug, owner_profile_id, publisher_id, created_by_profile_id
    ) values (
      '${packageRecordId}', 'mod', 'snow', '${profileId}', '${publisherId}', '${profileId}'
    );
    insert into workshop_package_version_workflows (
      work_item_id, package_record_id, creation_request_id,
      creation_command_hash, created_by_profile_id
    ) values (
      '${workItemId}', '${packageRecordId}', '${workItemId}',
      '${'a'.repeat(64)}', '${profileId}'
    );
    insert into workshop_authoring_drafts (
      draft_id, work_item_id, content_envelope, content_hash, payload_bytes,
      created_by_profile_id, updated_by_profile_id
    ) values (
      '${draftId}', '${workItemId}', '{"schemaVersion":1,"data":{}}',
      '${'c'.repeat(64)}', 29, '${profileId}', '${profileId}'
    );

    insert into workshop_unpublished_quota_allocations (
      package_record_id, work_item_id, content_owner_profile_id, content_bytes
    ) values ('${packageRecordId}', '${workItemId}', '${profileId}', 29);

    set session_replication_role = replica;
    insert into workshop_image_upload_intents (
      upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
      environment, state, quarantine_pathname, declared_byte_length,
      uploaded_byte_length, reserved_bytes, uploaded_content_type, uploaded_etag,
      private_object_id, lease_id, lease_acquired_at, lease_expires_at, attempt_count,
      upload_token_expires_at, expires_at, uploaded_at, raw_reconcile_until_at,
      created_at, updated_at
    ) values (
      '${plannedIntentId}', '01890d57-02d8-7cc1-98a1-123456789a20', '${profileId}',
      '${packageRecordId}', '${draftId}', 'preview', 'processing',
      'quarantine/${plannedIntentId}/source', 2048, 2048, ${2048 + headroomBytes},
      'image/png', 'planned-source-etag', '${plannedObjectId}',
      '01890d57-02d8-7cc1-98a1-123456789a21', statement_timestamp(),
      statement_timestamp() + interval '2 minutes', 1,
      statement_timestamp() + interval '5 minutes', statement_timestamp() + interval '6 hours',
      statement_timestamp(), statement_timestamp() + interval '6 hours',
      statement_timestamp(), statement_timestamp()
    );

    insert into workshop_image_upload_intents (
      upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
      environment, state, quarantine_pathname, declared_byte_length,
      uploaded_byte_length, reserved_bytes, uploaded_content_type, uploaded_etag,
      private_object_id, attempt_count, upload_token_expires_at, expires_at, uploaded_at,
      ready_at, attachment_fingerprint, attached_asset_id, attached_draft_revision,
      attached_at, raw_deleted_at, raw_reconcile_until_at, raw_reconciled_at,
      quota_released_at, created_at, updated_at
    ) values (
      '${attachedIntentId}', '01890d57-02d8-7cc1-98a1-123456789a22', '${profileId}',
      '${packageRecordId}', '${draftId}', 'preview', 'attached',
      'quarantine/${attachedIntentId}/source', 1024, 1024, 0, 'image/webp',
      'attached-source-etag', '${attachedObjectId}', 1,
      statement_timestamp() - interval '7 hours 55 minutes',
      statement_timestamp() - interval '2 hours',
      statement_timestamp() - interval '7 hours 50 minutes',
      statement_timestamp() - interval '7 hours 40 minutes', '${'d'.repeat(64)}',
      '${attachedAssetId}', 1, statement_timestamp() - interval '7 hours 30 minutes',
      statement_timestamp() - interval '1 hour 50 minutes',
      statement_timestamp() - interval '2 hours',
      statement_timestamp() - interval '1 hour 40 minutes',
      statement_timestamp() - interval '1 hour 30 minutes',
      statement_timestamp() - interval '8 hours', statement_timestamp()
    );

    insert into workshop_image_upload_intents (
      upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
      environment, state, quarantine_pathname, declared_byte_length,
      uploaded_byte_length, reserved_bytes, uploaded_content_type, uploaded_etag,
      private_object_id, attempt_count, upload_token_expires_at, expires_at, uploaded_at,
      ready_at, raw_deleted_at, raw_reconcile_until_at, raw_reconciled_at,
      quota_released_at, created_at, updated_at
    ) values (
      '${orphanIntentId}', '01890d57-02d8-7cc1-98a1-123456789a23', '${profileId}',
      '${packageRecordId}', '${draftId}', 'preview', 'ready',
      'quarantine/${orphanIntentId}/source', 1536, 1536, 0, 'image/webp',
      'orphan-source-etag', '${orphanObjectId}', 1,
      statement_timestamp() - interval '7 hours 55 minutes',
      statement_timestamp() - interval '2 hours',
      statement_timestamp() - interval '7 hours 50 minutes',
      statement_timestamp() - interval '7 hours 40 minutes',
      statement_timestamp() - interval '1 hour 50 minutes',
      statement_timestamp() - interval '2 hours',
      statement_timestamp() - interval '1 hour 40 minutes',
      statement_timestamp() - interval '1 hour 30 minutes',
      statement_timestamp() - interval '8 hours', statement_timestamp()
    );

    insert into workshop_image_upload_intents (
      upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
      environment, state, quarantine_pathname, declared_byte_length, reserved_bytes,
      private_object_id, attempt_count, upload_token_expires_at, expires_at,
      raw_deleted_at, raw_reconcile_until_at, raw_reconciled_at, quota_released_at,
      expired_at, created_at, updated_at
    ) values (
      '${deletedIntentId}', '01890d57-02d8-7cc1-98a1-123456789a24', '${profileId}',
      '${packageRecordId}', '${draftId}', 'preview', 'expired',
      'quarantine/${deletedIntentId}/source', 512, 0, '${deletedObjectId}', 1,
      statement_timestamp() - interval '9 days 23 hours 55 minutes',
      statement_timestamp() - interval '9 days 18 hours',
      statement_timestamp() - interval '9 days 17 hours 50 minutes',
      statement_timestamp() - interval '9 days 18 hours',
      statement_timestamp() - interval '9 days 17 hours 40 minutes',
      statement_timestamp() - interval '9 days 17 hours 30 minutes',
      statement_timestamp() - interval '9 days 17 hours 20 minutes',
      statement_timestamp() - interval '10 days', statement_timestamp()
    );

    insert into workshop_private_image_objects (
      private_object_id, source_upload_intent_id, owner_profile_id, package_record_id,
      environment, state, pathname, blob_id, sha256, mime_type, normalizer_version,
      width, height, byte_length, blur_data_url
    ) values (
      '${plannedObjectId}', '${plannedIntentId}', '${profileId}', '${packageRecordId}',
      'preview', 'planned', '${assetPath(plannedObjectId, plannedSha)}',
      'sha256:${plannedSha}', '${plannedSha}', 'image/webp', 'static-lossless-webp-v3',
      64, 64, 2048, 'data:image/webp;base64,AAAA'
    );
    insert into workshop_private_image_objects (
      private_object_id, source_upload_intent_id, owner_profile_id, package_record_id,
      environment, state, pathname, blob_url, blob_id, sha256, mime_type,
      normalizer_version, width, height, byte_length, blur_data_url, etag,
      reference_count, mutable_reference_count
    ) values (
      '${attachedObjectId}', '${attachedIntentId}', '${profileId}', '${packageRecordId}',
      'preview', 'active', '${assetPath(attachedObjectId, attachedSha)}',
      'https://private.example/${assetPath(attachedObjectId, attachedSha)}',
      'sha256:${attachedSha}', '${attachedSha}', 'image/webp',
      'static-lossless-webp-v3', 48, 48, 1024, 'data:image/webp;base64,AAAA',
      'attached-canonical-etag', 99, 77
    );
    insert into workshop_private_image_objects (
      private_object_id, source_upload_intent_id, owner_profile_id, package_record_id,
      environment, state, pathname, blob_url, blob_id, sha256, mime_type,
      normalizer_version, width, height, byte_length, blur_data_url, etag,
      reference_count, mutable_reference_count
    ) values (
      '${orphanObjectId}', '${orphanIntentId}', '${profileId}', '${packageRecordId}',
      'preview', 'active', '${assetPath(orphanObjectId, orphanSha)}',
      'https://private.example/${assetPath(orphanObjectId, orphanSha)}',
      'sha256:${orphanSha}', '${orphanSha}', 'image/webp',
      'static-lossless-webp-v3', 56, 56, 1536, 'data:image/webp;base64,AAAA',
      'orphan-canonical-etag', 5, 2
    );
    insert into workshop_private_image_objects (
      private_object_id, source_upload_intent_id, owner_profile_id, package_record_id,
      environment, state, pathname, blob_url, blob_id, sha256, mime_type,
      normalizer_version, width, height, byte_length, blur_data_url, etag,
      reference_count, mutable_reference_count, unreferenced_at, pending_delete_at,
      delete_attempt_count, quota_released_at, deleted_at, created_at, updated_at
    ) values (
      '${deletedObjectId}', '${deletedIntentId}', '${profileId}', '${packageRecordId}',
      'preview', 'deleted', '${assetPath(deletedObjectId, deletedSha)}',
      'https://private.example/${assetPath(deletedObjectId, deletedSha)}',
      'sha256:${deletedSha}', '${deletedSha}', 'image/webp',
      'static-lossless-webp-v3', 32, 32, 512, 'data:image/webp;base64,AAAA',
      'deleted-canonical-etag', 0, 0, statement_timestamp() - interval '4 days',
      statement_timestamp() - interval '2 days', 1,
      statement_timestamp() - interval '1 day', statement_timestamp() - interval '1 day',
      statement_timestamp() - interval '5 days', statement_timestamp()
    );

    insert into workshop_image_normalization_permits (
      permit_id, upload_intent_id, owner_profile_id, environment,
      global_slot, owner_slot, acquired_at, expires_at
    ) values (
      '01890d57-02d8-7cc1-98a1-123456789a2a', '${plannedIntentId}', '${profileId}',
      'preview', 1, 1, statement_timestamp(), statement_timestamp() + interval '1 minute'
    );

    insert into workshop_draft_private_image_references (
      draft_id, asset_id, private_object_id, package_record_id
    ) values ('${draftId}', '${attachedAssetId}', '${attachedObjectId}', '${packageRecordId}');
    insert into workshop_unpublished_private_image_allocations (
      package_record_id, private_object_id
    ) values ('${packageRecordId}', '${attachedObjectId}');
    insert into workshop_submission_private_image_references (
      submission_id, asset_id, private_object_id, blob_id
    ) values (
      '${submissionId}', '${attachedAssetId}', '${attachedObjectId}', 'sha256:${attachedSha}'
    );

    insert into workshop_release_publication_objects (
      object_id, release_publication_id, ordinal, build_plan_hash, object_inventory_hash,
      package_record_id, version, kind, environment, store, store_identity, public_origin,
      pathname, sha256, byte_length, mime_type, status, url, etag, content_type,
      updated_by_attempt_id, updated_by_generation, updated_by_workflow_run_id,
      written_at, verified_at
    ) values (
      '${publicationObjectId}', '${publicationId}', 0, '${'5'.repeat(64)}',
      '${'6'.repeat(64)}', '${packageRecordId}', '1.0.0', 'artifact', 'preview',
      'private', 'workshop-preview-blob-private', 'https://private.example',
      'packages/${packageRecordId}/releases/1.0.0/artifact.dymod', '${'7'.repeat(64)}',
      4096, 'application/octet-stream', 'verified',
      'https://private.example/packages/${packageRecordId}/releases/1.0.0/artifact.dymod',
      'publication-etag', 'application/octet-stream',
      '01890d57-02d8-7cc1-98a1-123456789a25', 1, 'publication-workflow',
      statement_timestamp(), statement_timestamp()
    );
    insert into workshop_registry_snapshots (
      snapshot_id, request_id, environment, trust_domain, generation, source_hash,
      index_object_id, index_pathname, index_sha256, index_byte_length, status,
      descriptor_envelope, descriptor_hash, published_pointer_etag,
      objects_verified_at, published_at
    ) values (
      '${snapshotId}', '01890d57-02d8-7cc1-98a1-123456789a26', 'preview', 'preview', 1,
      '${'8'.repeat(64)}', '01890d57-02d8-7cc1-98a1-123456789a27',
      'workshop-static/registry/v1/generations/1/index.json', '${'9'.repeat(64)}', 111,
      'published',
      '{"schemaVersion":1,"trustDomain":"preview","generation":"1","indexPath":"workshop-static/registry/v1/generations/1/index.json","indexSha256":"${'9'.repeat(64)}","indexByteLength":111}',
      '${'a'.repeat(64)}', 'registry-pointer-etag', statement_timestamp(), statement_timestamp()
    );
    insert into workshop_cleanup_outbox (
      outbox_id, topic, aggregate_id, payload, available_at
    ) values (
      '01890d57-02d8-7cc1-98a1-123456789a28', 'asset_expiry', '${plannedIntentId}',
      '{"schemaVersion":1,"data":{"outboxId":"01890d57-02d8-7cc1-98a1-123456789a28","uploadIntentId":"${plannedIntentId}"}}',
      statement_timestamp()
    ), (
      '01890d57-02d8-7cc1-98a1-123456789a29', 'asset_gc', '${orphanObjectId}',
      '{"schemaVersion":1,"data":{"outboxId":"01890d57-02d8-7cc1-98a1-123456789a29","privateObjectId":"${orphanObjectId}"}}',
      statement_timestamp()
    ), (
      '${publicationCleanupOutboxId}', 'publication_cleanup', '${publicationCleanupBatchId}',
      '{"schemaVersion":1,"data":{"outboxId":"${publicationCleanupOutboxId}","cleanupBatchId":"${publicationCleanupBatchId}"}}',
      statement_timestamp()
    );
    update workshop_profile_usage
    set unpublished_content_bytes = 29,
      unpublished_private_blob_bytes = 2560,
      private_blob_reserved_bytes = ${2048 + headroomBytes}
    where profile_id = '${profileId}';
    set session_replication_role = origin;
  `);
  await database.exec(`
    set session_replication_role = replica;
    insert into workshop_unpublished_private_image_allocations (
      package_record_id, private_object_id
    ) values ('${packageRecordId}', '${orphanObjectId}');
    set session_replication_role = origin;
  `);
}

describe('Workshop event-driven Asset rebaseline migration', () => {
  it('applies to a fresh database and is a journal no-op on rerun', async () => {
    const database = new PGlite();
    const drizzleDatabase = drizzle(database);
    const options = {
      migrationsFolder: workshopMigrationsFolder,
      migrationsSchema: 'drizzle',
      migrationsTable: '__workshop_migrations',
    } as const;
    try {
      await migrate(drizzleDatabase, options);
      await migrate(drizzleDatabase, options);
      const applied = await database.query<{ count: number }>(`
        select count(*)::int as count from drizzle.__workshop_migrations
      `);
      expect(applied.rows).toEqual([{ count: 3 }]);
    } finally {
      await database.close();
    }
  });

  it('fails closed on incomplete proof and rebaselines only Asset authority', async () => {
    const database = new PGlite();
    try {
      const rebaseline = await applyHistoricalBaseline(database);
      await seedHistoricalAssets(database);
      const publicationBefore = await database.query<{ row: unknown }>(`
        select to_jsonb(object) as row
        from workshop_release_publication_objects as object
        where object.object_id = '${publicationObjectId}'
      `);
      const registryBefore = await database.query<{ row: unknown }>(`
        select to_jsonb(snapshot) as row
        from workshop_registry_snapshots as snapshot
        where snapshot.snapshot_id = '${snapshotId}'
      `);
      const publicationCleanupBefore = await database.query<{ row: unknown }>(`
        select to_jsonb(outbox) as row
        from workshop_cleanup_outbox as outbox
        where outbox.outbox_id = '${publicationCleanupOutboxId}'
      `);

      await expect(applyMigration(database, rebaseline)).rejects.toThrow(
        'requires exact legacy Raw absence proof',
      );
      await expect(applyMigration(database, rebaseline, async () => {
        await database.exec(`
          ${rawProofTableSql}
          insert into workshop_asset_rebaseline_raw_absence (
            upload_intent_id, environment, pathname
          )
          select upload_intent_id, environment,
            case when upload_intent_id = '${deletedIntentId}'
              then quarantine_pathname || '-wrong' else quarantine_pathname end
          from workshop_image_upload_intents;
        `);
      })).rejects.toThrow('does not exactly match Asset intents');
      await expect(applyMigration(database, rebaseline, async () => {
        await stageExactRawProof(database);
      })).rejects.toThrow('requires staged GC outbox identities');

      const rolledBack = await database.query<{ exists: boolean }>(`
        select exists (
          select 1 from information_schema.columns
          where table_name = 'workshop_image_upload_intents'
            and column_name = 'declared_media_type'
        ) as exists
      `);
      expect(rolledBack.rows).toEqual([{ exists: false }]);

      await applyMigration(database, rebaseline, async () => {
        await stageExactRawProof(database);
        await stageExactGcOutbox(database);
      });

      const intents = await database.query<{
        upload_intent_id: string;
        state: string;
        reserved_bytes: number;
        quota_released: boolean;
        deadline_seconds: number;
        ready_seconds: number | null;
        attached_seconds: number | null;
      }>(`
        select upload_intent_id, state::text, reserved_bytes::int,
          quota_released_at is not null as quota_released,
          extract(epoch from (upload_deadline_at - created_at))::int as deadline_seconds,
          extract(epoch from (ready_at - created_at))::int as ready_seconds,
          extract(epoch from (attached_at - created_at))::int as attached_seconds
        from workshop_image_upload_intents
        order by upload_intent_id
      `);
      expect(intents.rows).toEqual([
        { upload_intent_id: plannedIntentId, state: 'expired', reserved_bytes: 0,
          quota_released: true, deadline_seconds: 180,
          ready_seconds: null, attached_seconds: null },
        { upload_intent_id: attachedIntentId, state: 'attached', reserved_bytes: 0,
          quota_released: true, deadline_seconds: 180,
          ready_seconds: 0, attached_seconds: 0 },
        { upload_intent_id: orphanIntentId, state: 'expired', reserved_bytes: 0,
          quota_released: true, deadline_seconds: 180,
          ready_seconds: null, attached_seconds: null },
        { upload_intent_id: deletedIntentId, state: 'expired', reserved_bytes: 0,
          quota_released: true, deadline_seconds: 180,
          ready_seconds: null, attached_seconds: null },
      ]);

      const objects = await database.query<{
        private_object_id: string;
        state: string;
        pathname: string;
        blob_url: string | null;
        etag: string | null;
        reference_count: number;
        mutable_reference_count: number;
        unreferenced: boolean;
        quota_released: boolean;
        immediately_due: boolean;
      }>(`
        select private_object_id, state::text, pathname, blob_url, etag,
          reference_count::int, mutable_reference_count::int,
          unreferenced_at is not null as unreferenced,
          quota_released_at is not null as quota_released,
          coalesce(delete_next_attempt_at <= statement_timestamp(), false) as immediately_due
        from workshop_private_image_objects
        order by private_object_id
      `);
      expect(objects.rows).toEqual([
        {
          private_object_id: plannedObjectId,
          state: 'pending_delete',
          pathname: assetPath(plannedObjectId, '1'.repeat(64)),
          blob_url: null,
          etag: null,
          reference_count: 0,
          mutable_reference_count: 0,
          unreferenced: false,
          quota_released: false,
          immediately_due: true,
        },
        {
          private_object_id: attachedObjectId,
          state: 'active',
          pathname: assetPath(attachedObjectId, '2'.repeat(64)),
          blob_url: `https://private.example/${assetPath(attachedObjectId, '2'.repeat(64))}`,
          etag: 'attached-canonical-etag',
          reference_count: 2,
          mutable_reference_count: 1,
          unreferenced: false,
          quota_released: false,
          immediately_due: false,
        },
        {
          private_object_id: orphanObjectId,
          state: 'pending_delete',
          pathname: assetPath(orphanObjectId, '3'.repeat(64)),
          blob_url: `https://private.example/${assetPath(orphanObjectId, '3'.repeat(64))}`,
          etag: 'orphan-canonical-etag',
          reference_count: 0,
          mutable_reference_count: 0,
          unreferenced: true,
          quota_released: false,
          immediately_due: true,
        },
        {
          private_object_id: deletedObjectId,
          state: 'deleted',
          pathname: assetPath(deletedObjectId, '4'.repeat(64)),
          blob_url: `https://private.example/${assetPath(deletedObjectId, '4'.repeat(64))}`,
          etag: 'deleted-canonical-etag',
          reference_count: 0,
          mutable_reference_count: 0,
          unreferenced: true,
          quota_released: true,
          immediately_due: false,
        },
      ]);

      const usage = await database.query<{
        unpublished_private_blob_bytes: number;
        private_blob_reserved_bytes: number;
      }>(`
        select unpublished_private_blob_bytes::int, private_blob_reserved_bytes::int
        from workshop_profile_usage where profile_id = '${profileId}'
      `);
      expect(usage.rows).toEqual([{
        unpublished_private_blob_bytes: 2048 + 1024 + 1536,
        private_blob_reserved_bytes: 0,
      }]);

      const assetOutbox = await database.query<{
        outbox_id: string;
        aggregate_id: string;
        payload_outbox_id: string;
        private_object_id: string;
      }>(`
        select outbox_id, aggregate_id,
          payload #>> '{data,outboxId}' as payload_outbox_id,
          payload #>> '{data,privateObjectId}' as private_object_id
        from workshop_cleanup_outbox
        where topic = 'asset_gc'
        order by aggregate_id
      `);
      expect(assetOutbox.rows).toEqual([
        {
          outbox_id: plannedGcOutboxId,
          aggregate_id: plannedObjectId,
          payload_outbox_id: plannedGcOutboxId,
          private_object_id: plannedObjectId,
        },
        {
          outbox_id: orphanGcOutboxId,
          aggregate_id: orphanObjectId,
          payload_outbox_id: orphanGcOutboxId,
          private_object_id: orphanObjectId,
        },
      ]);

      const publicationAfter = await database.query<{ row: unknown }>(`
        select to_jsonb(object) as row
        from workshop_release_publication_objects as object
        where object.object_id = '${publicationObjectId}'
      `);
      const registryAfter = await database.query<{ row: unknown }>(`
        select to_jsonb(snapshot) as row
        from workshop_registry_snapshots as snapshot
        where snapshot.snapshot_id = '${snapshotId}'
      `);
      const publicationCleanupAfter = await database.query<{ row: unknown }>(`
        select to_jsonb(outbox) as row
        from workshop_cleanup_outbox as outbox
        where outbox.outbox_id = '${publicationCleanupOutboxId}'
      `);
      expect(publicationAfter.rows).toEqual(publicationBefore.rows);
      expect(registryAfter.rows).toEqual(registryBefore.rows);
      expect(publicationCleanupAfter.rows).toEqual(publicationCleanupBefore.rows);

      const removedRuntimeDebt = await database.query<{
        permit_count: number;
        asset_expiry_count: number;
      }>(`
        select
          (select count(*)::int from workshop_image_normalization_permits) as permit_count,
          (select count(*)::int from workshop_cleanup_outbox
            where topic = 'asset_expiry') as asset_expiry_count
      `);
      expect(removedRuntimeDebt.rows).toEqual([{
        permit_count: 0,
        asset_expiry_count: 0,
      }]);

      const allocations = await database.query<{ private_object_id: string }>(`
        select private_object_id
        from workshop_unpublished_private_image_allocations
        order by private_object_id
      `);
      expect(allocations.rows).toEqual([{
        private_object_id: attachedObjectId,
      }]);

      const contract = await database.query<{
        intent_states: string[];
        object_states: string[];
        legacy_column_count: number;
        legacy_function_count: number;
      }>(`
        select
          array(select enumlabel from pg_enum
            where enumtypid = 'workshop_image_upload_intent_state'::regtype
            order by enumsortorder) as intent_states,
          array(select enumlabel from pg_enum
            where enumtypid = 'workshop_private_image_object_state'::regtype
            order by enumsortorder) as object_states,
          (select count(*)::int from information_schema.columns
            where (table_name = 'workshop_image_upload_intents' and column_name in (
              'quarantine_pathname', 'uploaded_byte_length', 'uploaded_content_type',
              'uploaded_etag', 'uploaded_at', 'upload_token_expires_at', 'expires_at',
              'cleanup_lease_id', 'cleanup_lease_acquired_at',
              'cleanup_lease_expires_at', 'cleanup_attempt_count',
              'cleanup_failure_code', 'cleanup_next_attempt_at', 'raw_deleted_at',
              'raw_reconcile_until_at', 'raw_reconciled_at', 'lease_expires_at',
              'ready_expires_at'
            )) or (table_name = 'workshop_private_image_objects' and column_name in (
              'provider_write_authorized_at', 'reconcile_until_at', 'reconciled_at'
            )) or (table_name = 'workshop_image_normalization_permits' and column_name in (
              'expires_at'
            ))) as legacy_column_count,
          (select count(*)::int from pg_proc where proname in (
            'workshop_release_private_image_quota_if_unallocated',
            'workshop_guard_private_image_reconciliation_update'
          )) as legacy_function_count
      `);
      expect(contract.rows).toEqual([{
        intent_states: ['reserved', 'processing', 'ready', 'attached', 'failed', 'expired'],
        object_states: ['planned', 'active', 'pending_delete', 'deleted'],
        legacy_column_count: 0,
        legacy_function_count: 0,
      }]);
    } finally {
      await database.close();
    }
  });
});
