import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from '@jest/globals';

const migrationDirectory = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../drizzle',
);
const preManagedImageMigrationNames = [
  '20260718045655_workshop_database_foundation.sql',
  '20260718054531_workshop_role_history_guards.sql',
  '20260718072621_workshop-package-slug-length.sql',
] as const;
const managedImageMigrationName = '20260718113737_workshop_managed_images.sql';
const validationMigrationName = '20260718130137_workshop_validation_submissions.sql';

async function applyMigration(database: PGlite, migrationName: string): Promise<void> {
  const migration = await readFile(resolve(migrationDirectory, migrationName), 'utf8');
  for (const statement of migration.split('--> statement-breakpoint')) {
    if (statement.trim().length > 0) await database.exec(statement);
  }
}

describe('Workshop managed image migration upgrade', () => {
  it('upgrades an M5 authoring database as one cohesive forward migration', async () => {
    const database = new PGlite();
    const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
    const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789abd';
    const workItemId = '01890d57-02d8-7cc1-98a1-123456789abe';
    const draftId = '01890d57-02d8-7cc1-98a1-123456789abf';
    const uploadIntentId = '01890d57-02d8-7cc1-98a1-123456789ac0';
    const privateObjectId = '01890d57-02d8-7cc1-98a1-123456789ac1';
    const invalidUploadIntentId = '01890d57-02d8-7cc1-98a1-123456789ac2';
    const invalidPrivateObjectId = '01890d57-02d8-7cc1-98a1-123456789ac3';
    const assetId = '01890d57-02d8-7cc1-98a1-123456789ac6';
    const normalizationLeaseId = '01890d57-02d8-7cc1-98a1-123456789ac7';
    const sha256 = 'f'.repeat(64);
    const publisherId = `pub_v1_${'a'.repeat(32)}`;

    try {
      for (const migrationName of preManagedImageMigrationNames) {
        await applyMigration(database, migrationName);
      }
      await database.exec(`
        insert into workshop_publisher_profiles (
          profile_id, discord_subject_key, publisher_id,
          last_known_username, last_known_display_name
        ) values (
          '${profileId}', 'dsk_v1_${'b'.repeat(64)}', '${publisherId}', 'snow', 'Snow'
        );
        insert into workshop_profile_usage (
          profile_id, mutable_draft_bytes, private_blob_bytes
        ) values ('${profileId}', 29, 0);
        insert into workshop_packages (
          package_record_id, type, slug, owner_profile_id, publisher_id, created_by_profile_id
        ) values (
          '${packageRecordId}', 'mod', 'snow', '${profileId}', '${publisherId}', '${profileId}'
        );
        insert into workshop_package_version_workflows (
          work_item_id, package_record_id, created_by_profile_id
        ) values ('${workItemId}', '${packageRecordId}', '${profileId}');
        insert into workshop_authoring_drafts (
          draft_id, work_item_id, content_envelope, content_hash, payload_bytes,
          created_by_profile_id, updated_by_profile_id
        ) values (
          '${draftId}', '${workItemId}', '{"schemaVersion":1,"data":{}}',
          '${'c'.repeat(64)}', 29, '${profileId}', '${profileId}'
        );
      `);

      const preUpgradeColumns = await database.query<{ column_name: string }>(`
        select column_name
        from information_schema.columns
        where table_schema = 'public'
          and table_name = 'workshop_profile_usage'
          and column_name = 'private_blob_reserved_bytes'
      `);
      expect(preUpgradeColumns.rows).toEqual([]);

      await applyMigration(database, managedImageMigrationName);

      const usage = await database.query<{
        mutable_draft_bytes: number;
        private_blob_bytes: number;
        private_blob_reserved_bytes: number;
      }>(`
        select mutable_draft_bytes, private_blob_bytes, private_blob_reserved_bytes
        from workshop_profile_usage
        where profile_id = $1
      `, [profileId]);
      expect(usage.rows).toEqual([{
        mutable_draft_bytes: 29,
        private_blob_bytes: 0,
        private_blob_reserved_bytes: 0,
      }]);

      const managedTables = await database.query<{ table_name: string }>(`
        select table_name
        from information_schema.tables
        where table_schema = 'public'
          and table_name in (
            'workshop_image_upload_intents',
            'workshop_private_image_objects',
            'workshop_draft_private_image_references'
          )
        order by table_name
      `);
      expect(managedTables.rows.map(({ table_name }) => table_name)).toEqual([
        'workshop_draft_private_image_references',
        'workshop_image_upload_intents',
        'workshop_private_image_objects',
      ]);

      const workflowIndex = await database.query<{ indexname: string }>(`
        select indexname
        from pg_indexes
        where schemaname = 'public'
          and indexname = 'workshop_package_version_workflows_package_created_idx'
      `);
      expect(workflowIndex.rows).toEqual([{
        indexname: 'workshop_package_version_workflows_package_created_idx',
      }]);

      await database.exec(`
        begin;
        update workshop_profile_usage
        set private_blob_reserved_bytes = 18874368
        where profile_id = '${profileId}';
        insert into workshop_image_upload_intents (
          upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
          environment, quarantine_pathname, declared_byte_length, reserved_bytes,
          private_object_id, upload_token_expires_at, expires_at, raw_reconcile_until_at
        ) values (
          '${uploadIntentId}', '01890d57-02d8-7cc1-98a1-123456789ac4', '${profileId}',
          '${packageRecordId}', '${draftId}', 'preview',
          'quarantine/${uploadIntentId}/source', 4096, 18874368,
          '${privateObjectId}', statement_timestamp() + interval '10 minutes',
          statement_timestamp() + interval '23 hours',
          statement_timestamp() + interval '23 hours'
        );
        commit;
      `);
      await expect(database.exec(`
        update workshop_image_upload_intents
        set declared_byte_length = 8192
        where upload_intent_id = '${uploadIntentId}'
      `)).rejects.toThrow(/immutable/u);

      await expect(database.exec(`
        insert into workshop_image_upload_intents (
          upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
          environment, quarantine_pathname, declared_byte_length, reserved_bytes,
          private_object_id, upload_token_expires_at, expires_at, raw_reconcile_until_at
        ) values (
          '${invalidUploadIntentId}', '01890d57-02d8-7cc1-98a1-123456789ac5', '${profileId}',
          '${packageRecordId}', '${draftId}', 'preview',
          'quarantine/${invalidUploadIntentId}/source', 4096, 1,
          '${invalidPrivateObjectId}', statement_timestamp() + interval '10 minutes',
          statement_timestamp() + interval '23 hours',
          statement_timestamp() + interval '23 hours'
        )
      `)).rejects.toThrow('workshop_upload_intents_reserved_bytes_range');

      await database.exec(`
        begin;
        update workshop_profile_usage
        set private_blob_reserved_bytes = 37748736
        where profile_id = '${profileId}';
        insert into workshop_image_upload_intents (
          upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
          environment, state, quarantine_pathname, declared_byte_length, reserved_bytes,
          uploaded_byte_length, uploaded_content_type, uploaded_etag, uploaded_at,
          private_object_id, lease_id, lease_acquired_at, lease_expires_at, attempt_count,
          upload_token_expires_at, expires_at, raw_reconcile_until_at
        ) values (
          '${invalidUploadIntentId}', '01890d57-02d8-7cc1-98a1-123456789ac5', '${profileId}',
          '${packageRecordId}', '${draftId}', 'preview', 'processing',
          'quarantine/${invalidUploadIntentId}/source', 4096, 18874368,
          4096, 'image/png', 'raw-etag-upgrade', statement_timestamp(),
          '${invalidPrivateObjectId}', '${normalizationLeaseId}', statement_timestamp(),
          statement_timestamp() + interval '5 minutes', 1,
          statement_timestamp() + interval '5 minutes',
          statement_timestamp() + interval '24 hours',
          statement_timestamp() + interval '24 hours'
        );
        commit;
        insert into workshop_private_image_objects (
          private_object_id, source_upload_intent_id, owner_profile_id, package_record_id,
          environment, pathname, blob_id, sha256, mime_type,
          normalizer_version, width, height, byte_length
        ) values (
          '${invalidPrivateObjectId}', '${invalidUploadIntentId}', '${profileId}',
          '${packageRecordId}', 'preview',
          'packages/${packageRecordId}/drafts/${draftId}/assets/${invalidPrivateObjectId}/${sha256}.webp',
          'sha256:${sha256}', '${sha256}', 'image/webp', 'sharp-static-webp-v1',
          512, 512, 4096
        );
        begin;
        update workshop_profile_usage
        set private_blob_reserved_bytes = 29360128, private_blob_bytes = 4096
        where profile_id = '${profileId}';
        update workshop_private_image_objects
        set state = 'active', blob_url = 'https://private.example/${invalidPrivateObjectId}',
            etag = 'etag-upgrade', unreferenced_at = statement_timestamp(),
            updated_at = statement_timestamp()
        where private_object_id = '${invalidPrivateObjectId}';
        update workshop_image_upload_intents
        set state = 'ready', reserved_bytes = 10485760,
            lease_id = null, lease_acquired_at = null, lease_expires_at = null,
            ready_at = statement_timestamp(),
            cleanup_next_attempt_at = upload_token_expires_at + interval '3 minutes',
            updated_at = statement_timestamp()
        where upload_intent_id = '${invalidUploadIntentId}';
        commit;
        insert into workshop_package_asset_identities (asset_id, package_record_id)
        values ('${assetId}', '${packageRecordId}');
        insert into workshop_draft_private_image_references (
          draft_id, asset_id, private_object_id, package_record_id
        ) values ('${draftId}', '${assetId}', '${invalidPrivateObjectId}', '${packageRecordId}');
      `);

      await applyMigration(database, validationMigrationName);

      const backfilledReference = await database.query<{
        reference_count: number;
        mutable_reference_count: number;
        quota_released_at: Date | null;
      }>(`
        select reference_count::int, mutable_reference_count::int, quota_released_at
        from workshop_private_image_objects
        where private_object_id = $1
      `, [invalidPrivateObjectId]);
      expect(backfilledReference.rows).toEqual([{
        reference_count: 1,
        mutable_reference_count: 1,
        quota_released_at: null,
      }]);
    } finally {
      await database.close();
    }
  });
});
