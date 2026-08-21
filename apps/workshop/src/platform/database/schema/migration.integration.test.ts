import { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789abd';
const workItemId = '01890d57-02d8-7cc1-98a1-123456789abe';
const draftId = '01890d57-02d8-7cc1-98a1-123456789abf';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const normalizedImageReservationBytes = 8_388_608;
const imageUploadPeakReservationBytes = (declaredByteLength: number) =>
  declaredByteLength + normalizedImageReservationBytes;

let database: PGlite;
let testDatabase: WorkshopPGliteTestDatabase;

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  database = testDatabase.database;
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
      work_item_id, package_record_id, created_by_profile_id
    ) values ('${workItemId}', '${packageRecordId}', '${profileId}');
    insert into workshop_authoring_drafts (
      draft_id, work_item_id, content_envelope, content_hash, payload_bytes,
      created_by_profile_id, updated_by_profile_id
    ) values (
      '${draftId}', '${workItemId}', '{"schemaVersion":1,"data":{}}', '${'c'.repeat(64)}', 29,
      '${profileId}', '${profileId}'
    );
    insert into workshop_unpublished_quota_allocations (
      package_record_id, work_item_id, content_owner_profile_id, content_bytes
    ) values (
      '${packageRecordId}', '${workItemId}', '${profileId}', 29
    );
  `);
});

afterEach(async () => {
  await testDatabase.close();
});

describe('Workshop PostgreSQL foundation', () => {
  it('executes the committed migration and derives immutable public identity', async () => {
    const migrations = await database.query<{ count: number }>(`
      select count(*)::int as count from drizzle.__workshop_migrations
    `);
    expect(migrations.rows[0]?.count).toBe(2);
    const result = await database.query<{ package_id: string }>(
      'select package_id from workshop_packages where package_record_id = $1',
      [packageRecordId],
    );
    expect(result.rows).toEqual([{ package_id: `mod:${publisherId}.snow` }]);
    const profileDefaults = await database.query<{
      identity_snapshot_observed: boolean;
      public_projection_revision: number;
      security_revision: number;
    }>(`
      select
        identity_snapshot_observed_at is not null as identity_snapshot_observed,
        public_projection_revision::int,
        security_revision::int
      from workshop_publisher_profiles
      where profile_id = $1
    `, [profileId]);
    expect(profileDefaults.rows).toEqual([{
      identity_snapshot_observed: true,
      public_projection_revision: 0,
      security_revision: 0,
    }]);
    await expect(database.exec(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name, security_revision
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789ac6',
        'dsk_v1_${'e'.repeat(64)}', 'pub_v1_${'e'.repeat(32)}',
        'invalid', 'Invalid', -1
      )
    `)).rejects.toThrow('workshop_publisher_profiles_security_revision_range');
    await expect(database.exec(
      `update workshop_packages set slug = 'renamed' where package_record_id = '${packageRecordId}'`,
    )).rejects.toThrow('Workshop package identity is immutable');
  });

  it('enforces the same package slug length bound as the authoring contract', async () => {
    await expect(database.exec(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id, created_by_profile_id
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789ac5', 'mod', '${'s'.repeat(65)}',
        '${profileId}', '${publisherId}', '${profileId}'
      )
    `)).rejects.toThrow('workshop_packages_slug_length');
  });

  it('enforces package availability as a monotonic state machine', async () => {
    const initial = await database.query<{
      active: boolean;
      availability_revision: number;
      starts_at_creation: boolean;
    }>(`
      select deleted_at is null and deleted_by_profile_id is null as active,
        availability_revision,
        availability_updated_at = created_at as starts_at_creation
      from workshop_packages
      where package_record_id = $1
    `, [packageRecordId]);
    expect(initial.rows).toEqual([{
      active: true,
      availability_revision: 0,
      starts_at_creation: true,
    }]);

    await expect(database.query(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id,
        created_by_profile_id, created_at, updated_at,
        availability_revision, availability_updated_at
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789ac7', 'mod', 'bad_epoch',
        $1, $2, $1, statement_timestamp(), statement_timestamp(),
        1, statement_timestamp()
      )
    `, [profileId, publisherId])).rejects.toThrow(
      'Workshop package must start active at availability revision zero',
    );

    await database.exec('set session_replication_role = replica');
    try {
      await database.query(`
        update workshop_packages
        set first_published_at = statement_timestamp(),
          updated_at = statement_timestamp()
        where package_record_id = $1
      `, [packageRecordId]);
    } finally {
      await database.exec('set session_replication_role = origin');
    }
    await expect(database.query(`
      update workshop_packages
      set availability_revision = availability_revision + 2
      where package_record_id = $1
    `, [packageRecordId])).rejects.toThrow(
      'Workshop package availability tuple is immutable without a state transition',
    );

    await expect(database.query(`
      with transition as (
        select greatest(
          statement_timestamp(),
          availability_updated_at + interval '1 millisecond',
          updated_at + interval '1 millisecond'
        ) as changed_at
        from workshop_packages
        where package_record_id = $1
      )
      update workshop_packages as package
      set deleted_at = transition.changed_at,
        deleted_by_profile_id = $2,
        availability_updated_at = transition.changed_at,
        updated_at = transition.changed_at
      from transition
      where package.package_record_id = $1
    `, [packageRecordId, profileId])).rejects.toThrow(
      'Invalid Workshop package availability transition',
    );

    await database.query(`
      with transition as (
        select greatest(
          statement_timestamp(),
          availability_updated_at + interval '1 millisecond',
          updated_at + interval '1 millisecond'
        ) as changed_at
        from workshop_packages
        where package_record_id = $1
      )
      update workshop_packages as package
      set deleted_at = transition.changed_at,
        deleted_by_profile_id = $2,
        availability_revision = package.availability_revision + 1,
        availability_updated_at = transition.changed_at,
        updated_at = transition.changed_at
      from transition
      where package.package_record_id = $1
    `, [packageRecordId, profileId]);
    const deleted = await database.query<{
      availability_revision: number;
      deleted_by_profile_id: string | null;
      deletion_time_matches: boolean;
    }>(`
      select availability_revision, deleted_by_profile_id,
        deleted_at = availability_updated_at as deletion_time_matches
      from workshop_packages
      where package_record_id = $1
    `, [packageRecordId]);
    expect(deleted.rows).toEqual([{
      availability_revision: 1,
      deleted_by_profile_id: profileId,
      deletion_time_matches: true,
    }]);

    await expect(database.query(`
      update workshop_packages
      set deleted_at = null,
        deleted_by_profile_id = null,
        availability_revision = availability_revision + 1,
        updated_at = availability_updated_at
      where package_record_id = $1
    `, [packageRecordId])).rejects.toThrow(
      'Invalid Workshop package availability transition',
    );

    await database.query(`
      with transition as (
        select greatest(
          statement_timestamp(),
          availability_updated_at + interval '1 millisecond',
          updated_at + interval '1 millisecond'
        ) as changed_at
        from workshop_packages
        where package_record_id = $1
      )
      update workshop_packages as package
      set deleted_at = null,
        deleted_by_profile_id = null,
        availability_revision = package.availability_revision + 1,
        availability_updated_at = transition.changed_at,
        updated_at = transition.changed_at
      from transition
      where package.package_record_id = $1
    `, [packageRecordId]);
    const restored = await database.query<{
      active: boolean;
      availability_revision: number;
      update_time_matches: boolean;
    }>(`
      select deleted_at is null and deleted_by_profile_id is null as active,
        availability_revision,
        availability_updated_at = updated_at as update_time_matches
      from workshop_packages
      where package_record_id = $1
    `, [packageRecordId]);
    expect(restored.rows).toEqual([{
      active: true,
      availability_revision: 2,
      update_time_matches: true,
    }]);
  });

  it('rejects package availability revisions outside the JavaScript integer boundary', async () => {
    await database.exec('set session_replication_role = replica');
    try {
      await database.query(`
        update workshop_packages
        set first_published_at = statement_timestamp(),
          deleted_at = statement_timestamp() + interval '1 millisecond',
          deleted_by_profile_id = $2,
          availability_revision = 9007199254740991,
          availability_updated_at = statement_timestamp() + interval '1 millisecond',
          updated_at = statement_timestamp() + interval '1 millisecond'
        where package_record_id = $1
      `, [packageRecordId, profileId]);
      const safeBoundary = await database.query<{
        availability_revision: number;
      }>(`
        select availability_revision
        from workshop_packages
        where package_record_id = $1
      `, [packageRecordId]);
      expect(safeBoundary.rows).toEqual([{
        availability_revision: Number.MAX_SAFE_INTEGER,
      }]);

      await expect(database.query(`
        update workshop_packages
        set deleted_at = null,
          deleted_by_profile_id = null,
          availability_revision = 9007199254740992,
          availability_updated_at = availability_updated_at + interval '1 millisecond',
          updated_at = availability_updated_at + interval '1 millisecond'
        where package_record_id = $1
      `, [packageRecordId])).rejects.toThrow(
        'workshop_packages_availability_revision_range',
      );
    } finally {
      await database.exec('set session_replication_role = origin');
    }
  });

  it('indexes every package workflow for aggregate history and root deletion', async () => {
    const indexes = await database.query<{ indexdef: string }>(`
      select indexdef
      from pg_indexes
      where schemaname = 'public'
        and indexname = 'workshop_package_version_workflows_package_created_idx'
    `);
    expect(indexes.rows).toHaveLength(1);
    expect(indexes.rows[0]?.indexdef).toMatch(
      /\(package_record_id, created_at\)$/u,
    );
  });

  it('rotates subject lookup keys without permitting profile replacement', async () => {
    const isolatedProfileId = '01890d57-02d8-7cc1-98a1-123456789ac3';
    const isolatedPublisherId = `pub_v1_${'c'.repeat(32)}`;
    const nextSubjectKey = `dsk_v2_${'d'.repeat(64)}`;
    await database.exec(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name
      ) values (
        '${isolatedProfileId}', 'dsk_v1_${'c'.repeat(64)}',
        '${isolatedPublisherId}', 'isolated', 'Isolated'
      );
      update workshop_publisher_profiles
      set discord_subject_key = '${nextSubjectKey}'
      where profile_id = '${isolatedProfileId}';
    `);
    const result = await database.query<{ discord_subject_key: string }>(
      'select discord_subject_key from workshop_publisher_profiles where profile_id = $1',
      [isolatedProfileId],
    );
    expect(result.rows).toEqual([{ discord_subject_key: nextSubjectKey }]);
    await expect(database.exec(`
      update workshop_publisher_profiles
      set publisher_id = 'pub_v2_${'e'.repeat(32)}'
      where profile_id = '${isolatedProfileId}'
    `)).rejects.toThrow('Workshop publisher identity is immutable');
    await expect(database.exec(`
      delete from workshop_publisher_profiles where profile_id = '${isolatedProfileId}'
    `)).rejects.toThrow('Workshop publisher profile identity is permanent');
  });

  it('enforces one unfinished version workflow per package', async () => {
    await expect(database.exec(`
      insert into workshop_package_version_workflows (
        work_item_id, package_record_id, created_by_profile_id
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789ac0', '${packageRecordId}', '${profileId}'
      )
    `)).rejects.toThrow('workshop_package_version_workflows_active_package_unique');
  });

  it('enforces exact revision increments and freezes content permanently', async () => {
    await expect(database.exec(`
      update workshop_authoring_drafts
      set content_hash = '${'d'.repeat(64)}', payload_bytes = 45
      where draft_id = '${draftId}'
    `)).rejects.toThrow('must increment revision exactly once');

    await database.exec(`
      begin;
      update workshop_authoring_drafts
      set revision = 1,
          content_hash = '${'d'.repeat(64)}', payload_bytes = 45,
          updated_at = updated_at + interval '1 second'
      where draft_id = '${draftId}';
      update workshop_unpublished_quota_allocations
      set content_bytes = 45
      where package_record_id = '${packageRecordId}';
      insert into workshop_authoring_draft_slices (
        draft_id, draft_revision, kind, item_key,
        value_envelope, value_hash, value_bytes, updated_at
      )
      select
        draft_id, revision, 'basic', '',
        '{"schemaVersion":1,"data":{"present":true,"value":{"version":"1.0.0","displayName":"Changed","summary":"changed"}}}',
        '${'d'.repeat(64)}', 128, updated_at
      from workshop_authoring_drafts
      where draft_id = '${draftId}';
      commit;
      update workshop_authoring_drafts set frozen_at = now() where draft_id = '${draftId}';
    `);
    await expect(database.exec(`
      update workshop_authoring_drafts
      set revision = 2,
          content_hash = '${'e'.repeat(64)}', payload_bytes = 43,
          updated_at = now()
      where draft_id = '${draftId}'
    `)).rejects.toThrow('Frozen Workshop drafts are immutable');
  });

  it('rejects authoring number-mode bigints outside the JavaScript integer boundary', async () => {
    await database.exec('set session_replication_role = replica');
    try {
      await database.exec(`
        update workshop_authoring_drafts
        set revision = 9007199254740991,
            payload_bytes = 9007199254740991
        where draft_id = '${draftId}'
      `);
      const safeBoundary = await database.query<{
        payload_bytes: number;
        revision: number;
      }>(`
        select payload_bytes, revision
        from workshop_authoring_drafts
        where draft_id = '${draftId}'
      `);
      expect(safeBoundary.rows).toEqual([{
        payload_bytes: Number.MAX_SAFE_INTEGER,
        revision: Number.MAX_SAFE_INTEGER,
      }]);
      await expect(database.exec(`
        update workshop_authoring_drafts
        set revision = 9007199254740992
        where draft_id = '${draftId}'
      `)).rejects.toThrow('workshop_authoring_drafts_revision_nonnegative');
      await expect(database.exec(`
        update workshop_authoring_drafts
        set payload_bytes = 9007199254740992
        where draft_id = '${draftId}'
      `)).rejects.toThrow('workshop_authoring_drafts_payload_bytes_nonnegative');
    } finally {
      await database.exec('set session_replication_role = origin');
    }
  });

  it('keeps security audit events append-only', async () => {
    const eventId = '01890d57-02d8-7cc1-98a1-123456789ac4';
    await database.exec(`
      insert into workshop_security_audit_events (
        event_id, event_type, actor_profile_id, subject_profile_id, details_envelope
      ) values (
        '${eventId}', 'profile_status_changed', '${profileId}', '${profileId}',
        '{"schemaVersion":1,"data":{"action":"profile_status_changed"}}'
      )
    `);
    await expect(database.exec(`
      update workshop_security_audit_events
      set event_type = 'rewritten'
      where event_id = '${eventId}'
    `)).rejects.toThrow('Workshop security audit event history is immutable');
    await expect(database.exec(`
      delete from workshop_security_audit_events where event_id = '${eventId}'
    `)).rejects.toThrow('Workshop security audit event history is immutable');
  });

  it('allows one chronological role revocation but preserves all grant history', async () => {
    const grantId = '01890d57-02d8-7cc1-98a1-123456789ac1';
    await database.exec(`
      insert into workshop_role_grants (
        role_grant_id, profile_id, role, grant_source
      ) values ('${grantId}', '${profileId}', 'admin', 'bootstrap')
    `);
    await expect(database.exec(`
      update workshop_role_grants
      set revoked_at = granted_at - interval '1 second',
          revoked_by_profile_id = '${profileId}'
      where role_grant_id = '${grantId}'
    `)).rejects.toThrow('workshop_role_grants_revoked_after_granted');
    await database.exec(`
      update workshop_role_grants
      set revoked_at = now(), revoked_by_profile_id = '${profileId}'
      where role_grant_id = '${grantId}'
    `);
    await expect(database.exec(`
      update workshop_role_grants set role = 'moderator' where role_grant_id = '${grantId}'
    `)).rejects.toThrow('role grant identity is immutable');
    await expect(database.exec(`
      delete from workshop_role_grants where role_grant_id = '${grantId}'
    `)).rejects.toThrow('Workshop role grant history is immutable');
    await expect(database.exec(`
      insert into workshop_role_grants (
        role_grant_id, profile_id, role, grant_source
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789ac2', '${profileId}', 'admin', 'bootstrap'
      )
    `)).rejects.toThrow('workshop_role_grants_bootstrap_once_unique');
  });

  it('keeps private image metadata, references, and quota counters consistent', async () => {
    const uploadIntentId = '01890d57-02d8-7cc1-98a1-123456789ad0';
    const privateObjectId = '01890d57-02d8-7cc1-98a1-123456789ad1';
    const assetId = '01890d57-02d8-7cc1-98a1-123456789ad2';
    const clientRequestId = '01890d57-02d8-7cc1-98a1-123456789ad5';
    const sha256 = 'f'.repeat(64);

    await database.exec(`
      begin;
      insert into workshop_image_upload_intents (
        upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
        environment, state, quarantine_pathname, declared_byte_length, reserved_bytes,
        uploaded_byte_length, uploaded_content_type, uploaded_etag, uploaded_at,
        private_object_id, lease_id, lease_acquired_at, lease_expires_at, attempt_count,
        upload_token_expires_at, expires_at, raw_reconcile_until_at
      ) values (
        '${uploadIntentId}', '${clientRequestId}', '${profileId}',
        '${packageRecordId}', '${draftId}',
        'preview', 'processing', 'quarantine/${uploadIntentId}/source',
        1024, ${imageUploadPeakReservationBytes(1024)},
        1024, 'image/png', 'raw-etag-1', now(),
        '${privateObjectId}', '01890d57-02d8-7cc1-98a1-123456789ad9',
        now(), now() + interval '5 minutes', 1,
        now() + interval '5 minutes', now() + interval '6 hours',
        now() + interval '6 hours'
      );
      update workshop_profile_usage
      set private_blob_reserved_bytes = ${imageUploadPeakReservationBytes(1024)}
      where profile_id = '${profileId}';
      insert into workshop_private_image_objects (
        private_object_id, source_upload_intent_id, owner_profile_id, package_record_id,
        environment, pathname, blob_id, sha256, mime_type,
        normalizer_version, width, height, byte_length, blur_data_url
      ) values (
        '${privateObjectId}', '${uploadIntentId}', '${profileId}', '${packageRecordId}',
        'preview',
        'packages/${packageRecordId}/drafts/${draftId}/assets/${privateObjectId}/${sha256}.webp',
        'sha256:${sha256}', '${sha256}', 'image/webp', 'static-lossless-webp-v3',
        1024, 2048, 4096, 'data:image/webp;base64,AAAA'
      );
      update workshop_profile_usage
      set private_blob_reserved_bytes = 1024,
          unpublished_private_blob_bytes = 4096
      where profile_id = '${profileId}';
      update workshop_private_image_objects
      set state = 'active', blob_url = 'https://private.example/${privateObjectId}',
          etag = 'etag-1', unreferenced_at = statement_timestamp(),
          updated_at = statement_timestamp()
      where private_object_id = '${privateObjectId}';
      update workshop_image_upload_intents
      set state = 'ready', reserved_bytes = 1024,
          lease_id = null, lease_acquired_at = null, lease_expires_at = null,
          ready_at = statement_timestamp(),
          cleanup_next_attempt_at = upload_token_expires_at + interval '3 minutes',
          updated_at = statement_timestamp()
      where upload_intent_id = '${uploadIntentId}';
      commit;
      insert into workshop_package_asset_identities (asset_id, package_record_id)
      values ('${assetId}', '${packageRecordId}');
      insert into workshop_draft_private_image_references (
        draft_id, asset_id, private_object_id, package_record_id
      ) values ('${draftId}', '${assetId}', '${privateObjectId}', '${packageRecordId}');
    `);

    const referenced = await database.query<{
      reference_count: number;
      mutable_reference_count: number;
      unreferenced_at: Date | null;
    }>(`
      select reference_count::int, mutable_reference_count::int, unreferenced_at
      from workshop_private_image_objects
      where private_object_id = $1
    `, [privateObjectId]);
    expect(referenced.rows).toEqual([{
      reference_count: 1,
      mutable_reference_count: 1,
      unreferenced_at: null,
    }]);
    await expect(database.exec(`
      update workshop_private_image_objects
      set blur_data_url = 'data:image/webp;base64,AAAB'
      where private_object_id = '${privateObjectId}'
    `)).rejects.toThrow(
      'Workshop private image identity and normalized metadata are immutable',
    );

    const attachmentFingerprint = '7'.repeat(64);
    await database.exec(`
      update workshop_image_upload_intents
      set state = 'attached', attachment_fingerprint = '${attachmentFingerprint}',
          attached_asset_id = '${assetId}', attached_draft_revision = 1,
          attached_at = statement_timestamp(), updated_at = statement_timestamp()
      where upload_intent_id = '${uploadIntentId}'
    `);
    await expect(database.exec(`
      update workshop_image_upload_intents
      set attachment_fingerprint = '${'6'.repeat(64)}'
      where upload_intent_id = '${uploadIntentId}'
    `)).rejects.toThrow('attachment result is immutable');

    await expect(database.exec(`
      insert into workshop_image_upload_intents (
        upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
        environment, quarantine_pathname, declared_byte_length, reserved_bytes,
        private_object_id, upload_token_expires_at, expires_at, raw_reconcile_until_at
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789ad6', '${clientRequestId}', '${profileId}',
        '${packageRecordId}', '${draftId}',
        'preview', 'quarantine/01890d57-02d8-7cc1-98a1-123456789ad6/source',
        1024, ${imageUploadPeakReservationBytes(1024)},
        '01890d57-02d8-7cc1-98a1-123456789ad7',
        now() + interval '5 minutes', now() + interval '6 hours',
        now() + interval '6 hours'
      )
    `)).rejects.toThrow('workshop_upload_intents_owner_request_unique');

    const otherPackageRecordId = '01890d57-02d8-7cc1-98a1-123456789adb';
    const otherWorkItemId = '01890d57-02d8-7cc1-98a1-123456789adc';
    const otherDraftId = '01890d57-02d8-7cc1-98a1-123456789add';
    await database.exec(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id, created_by_profile_id
      ) values (
        '${otherPackageRecordId}', 'mod', 'other', '${profileId}', '${publisherId}', '${profileId}'
      );
      insert into workshop_package_version_workflows (
        work_item_id, package_record_id, created_by_profile_id
      ) values ('${otherWorkItemId}', '${otherPackageRecordId}', '${profileId}');
      insert into workshop_authoring_drafts (
        draft_id, work_item_id, content_envelope, content_hash, payload_bytes,
        created_by_profile_id, updated_by_profile_id
      ) values (
        '${otherDraftId}', '${otherWorkItemId}', '{"schemaVersion":1,"data":{}}',
        '${'8'.repeat(64)}', 29, '${profileId}', '${profileId}'
      );
      insert into workshop_unpublished_quota_allocations (
        package_record_id, work_item_id, content_owner_profile_id, content_bytes
      ) values (
        '${otherPackageRecordId}', '${otherWorkItemId}', '${profileId}', 29
      );
    `);
    await expect(database.exec(`
      insert into workshop_draft_private_image_references (
        draft_id, asset_id, private_object_id, package_record_id
      ) values (
        '${otherDraftId}', '${assetId}', '${privateObjectId}', '${packageRecordId}'
      )
    `)).rejects.toThrow('current editable allocation');

    await expect(database.exec(`
      update workshop_draft_private_image_references
      set private_object_id = '${privateObjectId}'
      where draft_id = '${draftId}' and asset_id = '${assetId}'
    `)).rejects.toThrow('Workshop immutable row cannot be updated');
    await expect(database.exec(`
      update workshop_private_image_objects
      set reference_count = 2
      where private_object_id = '${privateObjectId}'
    `)).rejects.toThrow('references own the reference count');
    await expect(database.exec(`
      update workshop_private_image_objects
      set state = 'pending_delete', pending_delete_at = now(), delete_next_attempt_at = now()
      where private_object_id = '${privateObjectId}'
    `)).rejects.toThrow();

    await database.exec(`
      delete from workshop_draft_private_image_references
      where draft_id = '${draftId}' and asset_id = '${assetId}';
    `);
    const released = await database.query<{
      unpublished_private_blob_bytes: number;
      reference_count: number;
      mutable_reference_count: number;
      quota_released_at: Date | null;
    }>(`
      select usage.unpublished_private_blob_bytes::int,
             object.reference_count::int,
             object.mutable_reference_count::int, object.quota_released_at
      from workshop_profile_usage as usage
      join workshop_private_image_objects as object
        on object.owner_profile_id = usage.profile_id
      where object.private_object_id = $1
    `, [privateObjectId]);
    expect(released.rows).toEqual([{
      unpublished_private_blob_bytes: 0,
      reference_count: 0,
      mutable_reference_count: 0,
      quota_released_at: expect.any(Date),
    }]);

    await database.exec(`
      begin;
      with reservations as (
        select ordinal,
          format('01890d57-02d8-7cc1-98a1-123456789e0%s', ordinal)::uuid
            as upload_intent_id,
          format('01890d57-02d8-7cc1-98a1-123456789f0%s', ordinal)::uuid
            as client_request_id,
          format('01890d57-02d8-7cc1-98a1-123456789d0%s', ordinal)::uuid
            as private_object_id
        from generate_series(0, 7) as series(ordinal)
      )
      insert into workshop_image_upload_intents (
        upload_intent_id, client_request_id, owner_profile_id,
        package_record_id, draft_id, environment, quarantine_pathname,
        declared_byte_length, reserved_bytes, private_object_id,
        upload_token_expires_at, expires_at, raw_reconcile_until_at
      )
      select upload_intent_id, client_request_id, '${profileId}',
        '${packageRecordId}', '${draftId}', 'preview',
        'quarantine/' || upload_intent_id::text || '/source',
        8388480, 16777088, private_object_id,
        now() + interval '5 minutes', now() + interval '6 hours',
        now() + interval '6 hours'
      from reservations;
      update workshop_profile_usage set private_blob_reserved_bytes = 134217728
      where profile_id = '${profileId}';
      commit;
    `);
    await expect(database.exec(`
      insert into workshop_draft_private_image_references (
        draft_id, asset_id, private_object_id, package_record_id
      ) values ('${draftId}', '${assetId}', '${privateObjectId}', '${packageRecordId}')
    `)).rejects.toThrow('workshop_profile_usage_private_blob_total_range');
    await database.exec(`
      begin;
      delete from workshop_image_upload_intents
      where upload_intent_id in (
        select format(
          '01890d57-02d8-7cc1-98a1-123456789e0%s', ordinal
        )::uuid
        from generate_series(0, 7) as series(ordinal)
      );
      update workshop_profile_usage set private_blob_reserved_bytes = 1024
      where profile_id = '${profileId}';
      commit;
      insert into workshop_draft_private_image_references (
        draft_id, asset_id, private_object_id, package_record_id
      ) values ('${draftId}', '${assetId}', '${privateObjectId}', '${packageRecordId}');
    `);
    const reReferenced = await database.query<{
      unpublished_private_blob_bytes: number;
      reference_count: number;
      mutable_reference_count: number;
      quota_released_at: Date | null;
    }>(`
      select usage.unpublished_private_blob_bytes::int,
             object.reference_count::int,
             object.mutable_reference_count::int, object.quota_released_at
      from workshop_profile_usage as usage
      join workshop_private_image_objects as object
        on object.owner_profile_id = usage.profile_id
      where object.private_object_id = $1
    `, [privateObjectId]);
    expect(reReferenced.rows).toEqual([{
      unpublished_private_blob_bytes: 4096,
      reference_count: 1,
      mutable_reference_count: 1,
      quota_released_at: null,
    }]);

    await database.exec(`
      delete from workshop_draft_private_image_references
      where draft_id = '${draftId}' and asset_id = '${assetId}';
    `);
    await expect(database.exec(`
      update workshop_private_image_objects
      set state = 'pending_delete', pending_delete_at = unreferenced_at,
          delete_next_attempt_at = unreferenced_at,
          updated_at = clock_timestamp()
      where private_object_id = '${privateObjectId}';
    `)).rejects.toThrow('workshop_private_images_deletion_shape');
    await database.exec(`
      update workshop_private_image_objects
      set state = 'pending_delete',
          pending_delete_at = unreferenced_at + interval '24 hours',
          delete_next_attempt_at = unreferenced_at + interval '24 hours',
          updated_at = clock_timestamp()
      where private_object_id = '${privateObjectId}';
    `);

    await expect(database.exec(`
      update workshop_private_image_objects
      set delete_lease_id = '01890d57-02d8-7cc1-98a1-123456789ad8',
          delete_attempt_count = 1
      where private_object_id = '${privateObjectId}'
    `)).rejects.toThrow('workshop_private_images_delete_lease_shape');

    await expect(database.exec(`
      insert into workshop_draft_private_image_references (
        draft_id, asset_id, private_object_id, package_record_id
      ) values ('${draftId}', '${assetId}', '${privateObjectId}', '${packageRecordId}')
    `)).rejects.toThrow('not active and referenceable');
    await expect(database.exec(`
      update workshop_private_image_objects
      set state = 'deleted', deleted_at = pending_delete_at + interval '1 minute',
          delete_next_attempt_at = null, updated_at = clock_timestamp()
      where private_object_id = '${privateObjectId}'
    `)).rejects.toThrow('current delete lease');
    await database.exec(`
      update workshop_private_image_objects
      set delete_lease_id = '01890d57-02d8-7cc1-98a1-123456789ad8',
          delete_lease_acquired_at = pending_delete_at + interval '1 second',
          delete_lease_expires_at = pending_delete_at + interval '5 minutes',
          delete_attempt_count = 1, updated_at = clock_timestamp()
      where private_object_id = '${privateObjectId}';
      update workshop_private_image_objects
      set state = 'deleted', deleted_at = pending_delete_at + interval '1 minute',
          delete_lease_id = null, delete_lease_acquired_at = null,
          delete_lease_expires_at = null, delete_next_attempt_at = null,
          updated_at = clock_timestamp()
      where private_object_id = '${privateObjectId}'
    `);
    await expect(database.exec(`
      delete from workshop_private_image_objects
      where private_object_id = '${privateObjectId}'
    `)).rejects.toThrow('Workshop immutable row cannot be updated');

    await expect(database.exec(`
      update workshop_profile_usage
      set unpublished_private_blob_bytes = 134217728,
          private_blob_reserved_bytes = 1
      where profile_id = '${profileId}'
    `)).rejects.toThrow('workshop_profile_usage_private_blob_total_range');
  });

  it('reconciles bounded upload reservations and preserves immutable facts', async () => {
    const uploadIntentId = '01890d57-02d8-7cc1-98a1-123456789ba0';
    const clientRequestId = '01890d57-02d8-7cc1-98a1-123456789ba1';
    const privateObjectId = '01890d57-02d8-7cc1-98a1-123456789ba2';

    await expect(database.exec(`
      insert into workshop_image_upload_intents (
        upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
        environment, quarantine_pathname, declared_byte_length, reserved_bytes,
        private_object_id, upload_token_expires_at, expires_at, raw_reconcile_until_at
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789ba3',
        '01890d57-02d8-7cc1-98a1-123456789ba4', '${profileId}',
        '${packageRecordId}', '${draftId}', 'preview',
        'quarantine/01890d57-02d8-7cc1-98a1-123456789ba3/source',
        1024, ${imageUploadPeakReservationBytes(1024)},
        '01890d57-02d8-7cc1-98a1-123456789ba5',
        now() + interval '5 minutes', now() + interval '6 hours',
        now() + interval '6 hours'
      )
    `)).rejects.toThrow('Workshop unpublished quota ledger is inconsistent');

    await database.exec(`
      begin;
      insert into workshop_image_upload_intents (
        upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
        environment, quarantine_pathname, declared_byte_length, reserved_bytes,
        private_object_id, upload_token_expires_at, expires_at, raw_reconcile_until_at
      ) values (
        '${uploadIntentId}', '${clientRequestId}', '${profileId}',
        '${packageRecordId}', '${draftId}', 'preview',
        'quarantine/${uploadIntentId}/source',
        1024, ${imageUploadPeakReservationBytes(1024)}, '${privateObjectId}',
        now() + interval '5 minutes', now() + interval '6 hours',
        now() + interval '6 hours'
      );
      update workshop_profile_usage
      set private_blob_reserved_bytes = ${imageUploadPeakReservationBytes(1024)},
        updated_at = statement_timestamp()
      where profile_id = '${profileId}';
      commit;
    `);
    const retained = await database.query<{
      declared_byte_length: number;
      retention_hours: number;
      raw_reconcile_matches_expiry: boolean;
    }>(`
      select declared_byte_length::int,
        extract(epoch from (expires_at - created_at))::int / 3600
          as retention_hours,
        raw_reconcile_until_at = expires_at as raw_reconcile_matches_expiry
      from workshop_image_upload_intents
      where upload_intent_id = $1
    `, [uploadIntentId]);
    expect(retained.rows).toEqual([{
      declared_byte_length: 1024,
      retention_hours: 6,
      raw_reconcile_matches_expiry: true,
    }]);

    await expect(database.exec(`
      update workshop_image_upload_intents
      set declared_byte_length = 2048
      where upload_intent_id = '${uploadIntentId}'
    `)).rejects.toThrow('Workshop image upload intent identity is immutable');

    await expect(database.exec(`
      insert into workshop_image_upload_intents (
        upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
        environment, quarantine_pathname, declared_byte_length, reserved_bytes,
        private_object_id, upload_token_expires_at, expires_at, raw_reconcile_until_at
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789ba6',
        '01890d57-02d8-7cc1-98a1-123456789ba7', '${profileId}',
        '${packageRecordId}', '${draftId}', 'preview',
        'quarantine/01890d57-02d8-7cc1-98a1-123456789ba6/source',
        1024, 1024, '01890d57-02d8-7cc1-98a1-123456789ba8',
        now() + interval '5 minutes', now() + interval '6 hours',
        now() + interval '6 hours'
      )
    `)).rejects.toThrow('workshop_upload_intents_reserved_bytes_range');

    await expect(database.exec(`
      insert into workshop_image_upload_intents (
        upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
        environment, quarantine_pathname, declared_byte_length, reserved_bytes,
        private_object_id, upload_token_expires_at, expires_at, raw_reconcile_until_at
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789ba9',
        '01890d57-02d8-7cc1-98a1-123456789baa', '${profileId}',
        '${packageRecordId}', '${draftId}', 'preview',
        'quarantine/01890d57-02d8-7cc1-98a1-123456789ba9/source',
        1024, ${imageUploadPeakReservationBytes(1024)},
        '01890d57-02d8-7cc1-98a1-123456789bab',
        now() + interval '5 minutes', now() + interval '6 hours 1 minute',
        now() + interval '6 hours 1 minute'
      )
    `)).rejects.toThrow('workshop_upload_intents_ttl');
  });

  it('retains private cleanup facts when an unpublished package is deleted', async () => {
    const uploadIntentId = '01890d57-02d8-7cc1-98a1-123456789ae0';
    const privateObjectId = '01890d57-02d8-7cc1-98a1-123456789ae1';
    const assetId = '01890d57-02d8-7cc1-98a1-123456789ae2';
    const clientRequestId = '01890d57-02d8-7cc1-98a1-123456789ae5';
    const sha256 = '9'.repeat(64);

    await database.exec(`
      insert into workshop_image_upload_intents (
        upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
        environment, state, quarantine_pathname, declared_byte_length, reserved_bytes,
        uploaded_byte_length, uploaded_content_type, uploaded_etag, uploaded_at,
        private_object_id, lease_id, lease_acquired_at, lease_expires_at, attempt_count,
        upload_token_expires_at, expires_at, raw_reconcile_until_at
      ) values (
        '${uploadIntentId}', '${clientRequestId}', '${profileId}',
        '${packageRecordId}', '${draftId}',
        'preview', 'processing', 'quarantine/${uploadIntentId}/source',
        2048, ${imageUploadPeakReservationBytes(2048)},
        2048, 'image/webp', 'raw-etag-2', now(),
        '${privateObjectId}', '01890d57-02d8-7cc1-98a1-123456789ae9',
        now(), now() + interval '5 minutes', 1,
        now() + interval '5 minutes', now() + interval '6 hours',
        now() + interval '6 hours'
      );
      update workshop_profile_usage
      set private_blob_reserved_bytes = ${imageUploadPeakReservationBytes(2048)}
      where profile_id = '${profileId}';
      insert into workshop_private_image_objects (
        private_object_id, source_upload_intent_id, owner_profile_id, package_record_id,
        environment, pathname, blob_id, sha256, mime_type,
        normalizer_version, width, height, byte_length, blur_data_url
      ) values (
        '${privateObjectId}', '${uploadIntentId}', '${profileId}', '${packageRecordId}',
        'preview',
        'packages/${packageRecordId}/drafts/${draftId}/assets/${privateObjectId}/${sha256}.webp',
        'sha256:${sha256}', '${sha256}', 'image/webp', 'static-lossless-webp-v3',
        512, 512, 2048, 'data:image/webp;base64,AAAA'
      );
      begin;
      update workshop_profile_usage
      set private_blob_reserved_bytes = 2048,
          unpublished_private_blob_bytes = 2048
      where profile_id = '${profileId}';
      update workshop_private_image_objects
      set state = 'active', blob_url = 'https://private.example/${privateObjectId}',
          etag = 'etag-2', unreferenced_at = statement_timestamp(),
          updated_at = statement_timestamp()
      where private_object_id = '${privateObjectId}';
      update workshop_image_upload_intents
      set state = 'ready', reserved_bytes = 2048,
          lease_id = null, lease_acquired_at = null, lease_expires_at = null,
          ready_at = statement_timestamp(),
          cleanup_next_attempt_at = upload_token_expires_at + interval '3 minutes',
          updated_at = statement_timestamp()
      where upload_intent_id = '${uploadIntentId}';
      commit;
      insert into workshop_package_asset_identities (asset_id, package_record_id)
      values ('${assetId}', '${packageRecordId}');
      insert into workshop_draft_private_image_references (
        draft_id, asset_id, private_object_id, package_record_id
      ) values ('${draftId}', '${assetId}', '${privateObjectId}', '${packageRecordId}');
    `);
    const plannedUploadIntentId = '01890d57-02d8-7cc1-98a1-123456789af0';
    const plannedPrivateObjectId = '01890d57-02d8-7cc1-98a1-123456789af1';
    const plannedReservation = imageUploadPeakReservationBytes(4096);
    const plannedSha256 = '8'.repeat(64);
    await database.exec(`
      insert into workshop_image_upload_intents (
        upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
        environment, state, quarantine_pathname, declared_byte_length, reserved_bytes,
        uploaded_byte_length, uploaded_content_type, uploaded_etag, uploaded_at,
        private_object_id, lease_id, lease_acquired_at, lease_expires_at, attempt_count,
        upload_token_expires_at, expires_at, raw_reconcile_until_at
      ) values (
        '${plannedUploadIntentId}', '01890d57-02d8-7cc1-98a1-123456789af5', '${profileId}',
        '${packageRecordId}', '${draftId}', 'preview', 'processing',
        'quarantine/${plannedUploadIntentId}/source', 4096, ${plannedReservation},
        4096, 'image/png', 'raw-etag-planned', now(),
        '${plannedPrivateObjectId}', '01890d57-02d8-7cc1-98a1-123456789af9',
        now(), now() + interval '5 minutes', 1,
        now() + interval '5 minutes', now() + interval '6 hours',
        now() + interval '6 hours'
      );
      update workshop_profile_usage
      set private_blob_reserved_bytes = ${plannedReservation + 2048}
      where profile_id = '${profileId}';
      insert into workshop_private_image_objects (
        private_object_id, source_upload_intent_id, owner_profile_id, package_record_id,
        environment, pathname, blob_id, sha256, mime_type,
        normalizer_version, width, height, byte_length, blur_data_url
      ) values (
        '${plannedPrivateObjectId}', '${plannedUploadIntentId}', '${profileId}',
        '${packageRecordId}', 'preview',
        'packages/${packageRecordId}/drafts/${draftId}/assets/${plannedPrivateObjectId}/${plannedSha256}.webp',
        'sha256:${plannedSha256}', '${plannedSha256}', 'image/webp',
        'static-lossless-webp-v3', 256, 256, 4096, 'data:image/webp;base64,AAAA'
      );
    `);
    await database.exec(
      `delete from workshop_packages where package_record_id = '${packageRecordId}'`,
    );

    const retainedObject = await database.query<{
      package_record_id: string | null;
      reference_count: number;
      unreferenced_at: Date | null;
      quota_released_at: Date | null;
    }>(`
      select package_record_id, reference_count::int, unreferenced_at, quota_released_at
      from workshop_private_image_objects
      where private_object_id = $1
    `, [privateObjectId]);
    expect(retainedObject.rows).toEqual([{
      package_record_id: null,
      reference_count: 0,
      unreferenced_at: expect.any(Date),
      quota_released_at: expect.any(Date),
    }]);

    const retainedIntent = await database.query<{
      package_record_id: string | null;
      draft_id: string | null;
    }>(`
      select package_record_id, draft_id
      from workshop_image_upload_intents
      where upload_intent_id = $1
    `, [uploadIntentId]);
    expect(retainedIntent.rows).toEqual([{
      package_record_id: null,
      draft_id: null,
    }]);

    const retainedPlanned = await database.query<{
      package_record_id: string | null;
      state: string;
      reserved_bytes: number;
      private_blob_reserved_bytes: number;
    }>(`
      select object.package_record_id, object.state,
             intent.reserved_bytes::int, usage.private_blob_reserved_bytes::int
      from workshop_private_image_objects as object
      join workshop_image_upload_intents as intent
        on intent.upload_intent_id = object.source_upload_intent_id
      join workshop_profile_usage as usage
        on usage.profile_id = object.owner_profile_id
      where object.private_object_id = $1
    `, [plannedPrivateObjectId]);
    expect(retainedPlanned.rows).toEqual([{
      package_record_id: null,
      state: 'planned',
      reserved_bytes: plannedReservation,
      private_blob_reserved_bytes: plannedReservation + 2048,
    }]);

    await expect(database.exec(`
      update workshop_private_image_objects
      set state = 'active', blob_url = 'https://private.example/${plannedPrivateObjectId}',
          etag = 'late-etag', unreferenced_at = statement_timestamp()
      where private_object_id = '${plannedPrivateObjectId}'
    `)).rejects.toThrow('current normalization lease');

    await database.exec(`
      begin;
      update workshop_private_image_objects
      set state = 'abandoning', pending_delete_at = statement_timestamp(),
          delete_next_attempt_at = statement_timestamp(), updated_at = statement_timestamp()
      where private_object_id = '${plannedPrivateObjectId}';
      update workshop_image_upload_intents
      set state = 'expired', lease_id = null, lease_acquired_at = null,
          lease_expires_at = null, expired_at = statement_timestamp(),
          cleanup_next_attempt_at = upload_token_expires_at + interval '3 minutes',
          updated_at = statement_timestamp()
      where upload_intent_id = '${plannedUploadIntentId}';
      commit;
    `);
    await expect(database.exec(`
      update workshop_image_upload_intents
      set reserved_bytes = 0, quota_released_at = statement_timestamp(),
          cleanup_next_attempt_at = null
      where upload_intent_id = '${plannedUploadIntentId}'
    `)).rejects.toThrow('Workshop image quota cannot be released before canonical cleanup');
    await expect(database.exec(`
      update workshop_private_image_objects
      set delete_lease_id = '01890d57-02d8-7cc1-98a1-123456789af8',
          delete_lease_acquired_at = pending_delete_at + interval '2 minutes',
          delete_lease_expires_at = pending_delete_at + interval '7 minutes',
          delete_attempt_count = 1
      where private_object_id = '${plannedPrivateObjectId}'
    `)).rejects.toThrow('workshop_private_images_deletion_shape');
    await database.exec(`
      update workshop_private_image_objects
      set delete_lease_id = '01890d57-02d8-7cc1-98a1-123456789af8',
          delete_lease_acquired_at = pending_delete_at + interval '3 minutes',
          delete_lease_expires_at = pending_delete_at + interval '8 minutes',
          delete_attempt_count = 1
      where private_object_id = '${plannedPrivateObjectId}';
      update workshop_private_image_objects
      set state = 'abandoned', deleted_at = pending_delete_at + interval '3 minutes 1 second',
          reconcile_until_at = pending_delete_at + interval '30 minutes',
          delete_lease_id = null, delete_lease_acquired_at = null,
          delete_lease_expires_at = null,
          delete_next_attempt_at = pending_delete_at + interval '15 minutes',
          updated_at = statement_timestamp()
      where private_object_id = '${plannedPrivateObjectId}';
    `);
    await database.exec(`
      begin;
      update workshop_profile_usage
      set private_blob_reserved_bytes = private_blob_reserved_bytes - 8388608
      where profile_id = '${profileId}';
      update workshop_image_upload_intents
      set reserved_bytes = 4096, updated_at = statement_timestamp()
      where upload_intent_id = '${plannedUploadIntentId}';
      commit;
    `);
    const cleanupLedger = await database.query<{
      state: string;
      reserved_bytes: number;
      unpublished_private_blob_bytes: number;
      private_blob_reserved_bytes: number;
      reconciled_at: Date | null;
      delete_next_attempt_at: Date | null;
    }>(`
      select object.state, intent.reserved_bytes::int,
             usage.unpublished_private_blob_bytes::int,
             usage.private_blob_reserved_bytes::int,
             object.reconciled_at, object.delete_next_attempt_at
      from workshop_private_image_objects as object
      join workshop_image_upload_intents as intent
        on intent.upload_intent_id = object.source_upload_intent_id
      join workshop_profile_usage as usage
        on usage.profile_id = object.owner_profile_id
      where object.private_object_id = $1
    `, [plannedPrivateObjectId]);
    expect(cleanupLedger.rows).toEqual([{
      state: 'abandoned',
      reserved_bytes: 4096,
      unpublished_private_blob_bytes: 0,
      private_blob_reserved_bytes: 6144,
      reconciled_at: null,
      delete_next_attempt_at: expect.any(Date),
    }]);

    // Model a canonical PUT that becomes visible only after the logical terminal
    // transition: the abandoned tombstone must remain lease-claimable until the
    // final post-horizon delete + HEAD reconciliation succeeds.
    await database.exec(`
      update workshop_private_image_objects
      set delete_lease_id = '01890d57-02d8-7cc1-98a1-123456789af7',
          delete_lease_acquired_at = reconcile_until_at,
          delete_lease_expires_at = reconcile_until_at + interval '5 minutes',
          delete_attempt_count = 2
      where private_object_id = '${plannedPrivateObjectId}'
    `);
    await expect(database.exec(`
      update workshop_private_image_objects
      set reconciled_at = reconcile_until_at - interval '1 second',
          delete_lease_id = null, delete_lease_acquired_at = null,
          delete_lease_expires_at = null, delete_next_attempt_at = null
      where private_object_id = '${plannedPrivateObjectId}'
    `)).rejects.toThrow();
    await database.exec(`
      update workshop_private_image_objects
      set reconciled_at = reconcile_until_at + interval '1 second',
          delete_lease_id = null, delete_lease_acquired_at = null,
          delete_lease_expires_at = null, delete_failure_code = null,
          delete_next_attempt_at = null, updated_at = statement_timestamp()
      where private_object_id = '${plannedPrivateObjectId}'
    `);
    const reconciled = await database.query<{
      state: string;
      reconcile_until_at: Date | null;
      reconciled_at: Date | null;
      delete_next_attempt_at: Date | null;
    }>(`
      select state, reconcile_until_at, reconciled_at, delete_next_attempt_at
      from workshop_private_image_objects
      where private_object_id = $1
    `, [plannedPrivateObjectId]);
    expect(reconciled.rows).toEqual([{
      state: 'abandoned',
      reconcile_until_at: expect.any(Date),
      reconciled_at: expect.any(Date),
      delete_next_attempt_at: null,
    }]);
    await expect(database.exec(`
      update workshop_private_image_objects
      set delete_lease_id = '01890d57-02d8-7cc1-98a1-123456789af6',
          delete_lease_acquired_at = reconciled_at + interval '1 minute',
          delete_lease_expires_at = reconciled_at + interval '6 minutes',
          delete_attempt_count = 3
      where private_object_id = '${plannedPrivateObjectId}'
    `)).rejects.toThrow('workshop_private_images_delete_lease_shape');
  });
});
