import { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  withReplicaFixtureWrites,
  createWorkshopPGliteTestDatabase,
  readWorkshopTestExpectedMigrationJournal,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';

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
    ) values (
      '${workItemId}', '${packageRecordId}', '${profileId}'
    );
    insert into workshop_authoring_drafts (
      draft_id, work_item_id, content_envelope, content_hash, payload_bytes,
      created_by_profile_id, updated_by_profile_id
    ) values (
      '${draftId}', '${workItemId}', '{"schemaVersion":1,"data":{}}', '${'c'.repeat(64)}', 29,
      '${profileId}', '${profileId}'
    );
    insert into workshop_package_creation_intents (
      created_by_profile_id, client_request_id, command_hash,
      package_record_id, work_item_id
    ) values (
      '${profileId}', '${workItemId}', '${'a'.repeat(64)}',
      '${packageRecordId}', '${workItemId}'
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
    expect(migrations.rows[0]?.count)
      .toBe(readWorkshopTestExpectedMigrationJournal().length);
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

    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        update workshop_packages
        set first_published_at = statement_timestamp(),
          updated_at = statement_timestamp()
        where package_record_id = $1
      `, [packageRecordId]);
    });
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
    await withReplicaFixtureWrites(database, async () => {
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
    });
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

  it('allows legacy profiles without a Discord ID and enforces unique valid bindings', async () => {
    const legacyProfileId = '01890d57-02d8-7cc1-98a1-123456789ac3';
    const discordAccountId = '123456789012345678';
    await database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name
      ) values ($1, $2, $3, 'legacy', 'Legacy')
    `, [legacyProfileId, `dsk_v1_${'c'.repeat(64)}`, `pub_v1_${'c'.repeat(32)}`]);

    const legacy = await database.query<{ discord_account_id: string | null }>(`
      select discord_account_id from workshop_publisher_profiles
      where profile_id in ($1, $2)
    `, [profileId, legacyProfileId]);
    expect(legacy.rows).toEqual([
      { discord_account_id: null },
      { discord_account_id: null },
    ]);

    await database.query(`
      update workshop_publisher_profiles set discord_account_id = $2
      where profile_id = $1
    `, [profileId, discordAccountId]);
    await expect(database.query(`
      update workshop_publisher_profiles set discord_account_id = $2
      where profile_id = $1
    `, [legacyProfileId, discordAccountId])).rejects.toThrow(
      'workshop_publisher_profiles_discord_account_id_unique',
    );
    await expect(database.query(`
      update workshop_publisher_profiles set discord_account_id = $2
      where profile_id = $1
    `, [legacyProfileId, 'invalid'])).rejects.toThrow(
      'workshop_publisher_profiles_discord_account_id_format',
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

  it('keeps package creation request identity immutable', async () => {
    await expect(database.exec(`
      update workshop_package_creation_intents
      set command_hash = '${'b'.repeat(64)}'
      where created_by_profile_id = '${profileId}' and client_request_id = '${workItemId}'
    `)).rejects.toThrow('Workshop package creation intent identity is immutable');
    await expect(database.exec(`
      update workshop_package_creation_intents
      set package_record_id = null, work_item_id = null
      where created_by_profile_id = '${profileId}' and client_request_id = '${workItemId}'
    `)).rejects.toThrow('Workshop package creation intent result is immutable');
    await expect(database.exec(`
      delete from workshop_package_creation_intents
      where created_by_profile_id = '${profileId}' and client_request_id = '${workItemId}'
    `)).rejects.toThrow('Workshop package creation intent is permanent');
  });

  it('requires a creation intent to address its actor-owned workflow and Draft', async () => {
    const otherProfileId = '01890d57-02d8-7cc1-98a1-123456789ac8';
    await database.exec(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name
      ) values (
        '${otherProfileId}', 'dsk_v1_${'f'.repeat(64)}',
        'pub_v1_${'f'.repeat(32)}', 'other', 'Other'
      )
    `);
    await expect(database.exec(`
      insert into workshop_package_creation_intents (
        created_by_profile_id, client_request_id, command_hash,
        package_record_id, work_item_id
      ) values (
        '${otherProfileId}', '01890d57-02d8-7cc1-98a1-123456789ac9',
        '${'b'.repeat(64)}', '${packageRecordId}', '${workItemId}'
      )
    `)).rejects.toThrow(
      'Workshop package creation intent requires its actor-owned workflow and Draft',
    );
    await expect(database.exec(`
      insert into workshop_package_creation_intents (
        created_by_profile_id, client_request_id, command_hash
      ) values (
        '${profileId}', '01890d57-02d8-7cc1-98a1-123456789aca', '${'b'.repeat(64)}'
      )
    `)).rejects.toThrow(
      'Workshop package creation intent requires its actor-owned workflow and Draft',
    );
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
    await withReplicaFixtureWrites(database, async () => {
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
    });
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

  it('uses the absolute upload deadline as the only normalization lifetime', async () => {
    await withReplicaFixtureWrites(database, async () => {
      await expect(database.exec(`
        insert into workshop_image_upload_intents (
          upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
          environment, state, declared_byte_length, declared_media_type, reserved_bytes,
          private_object_id, lease_id, lease_acquired_at, attempt_count,
          upload_deadline_at, created_at
        ) values (
          '01890d57-02d8-7cc1-98a1-123456789a31',
          '01890d57-02d8-7cc1-98a1-123456789a32', '${profileId}',
          '${packageRecordId}', '${draftId}', 'preview', 'processing', 1024, 'image/png',
          ${normalizedImageReservationBytes},
          '01890d57-02d8-7cc1-98a1-123456789a33',
          '01890d57-02d8-7cc1-98a1-123456789a34',
          statement_timestamp() + interval '3 minutes', 1,
          statement_timestamp() + interval '3 minutes', statement_timestamp()
        )
      `)).rejects.toThrow('workshop_upload_intents_lease_shape');

      await expect(database.exec(`
        insert into workshop_image_upload_intents (
          upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
          environment, state, declared_byte_length, declared_media_type, reserved_bytes,
          private_object_id, attempt_count, upload_deadline_at, ready_at,
          quota_released_at, created_at
        ) values (
          '01890d57-02d8-7cc1-98a1-123456789a35',
          '01890d57-02d8-7cc1-98a1-123456789a36', '${profileId}',
          '${packageRecordId}', '${draftId}', 'preview', 'ready', 1024, 'image/png', 0,
          '01890d57-02d8-7cc1-98a1-123456789a37', 1,
          statement_timestamp() + interval '3 minutes',
          statement_timestamp() + interval '3 minutes', statement_timestamp(),
          statement_timestamp()
        )
      `)).rejects.toThrow('workshop_upload_intents_deadline');

      await expect(database.exec(`
        insert into workshop_image_upload_intents (
          upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
          environment, state, declared_byte_length, declared_media_type, reserved_bytes,
          private_object_id, attempt_count, upload_deadline_at, ready_at,
          attachment_fingerprint, attached_asset_id, attached_draft_revision, attached_at,
          quota_released_at, created_at
        ) values (
          '01890d57-02d8-7cc1-98a1-123456789a38',
          '01890d57-02d8-7cc1-98a1-123456789a39', '${profileId}',
          '${packageRecordId}', '${draftId}', 'preview', 'attached', 1024, 'image/png', 0,
          '01890d57-02d8-7cc1-98a1-123456789a3a', 1,
          statement_timestamp() + interval '3 minutes',
          statement_timestamp() + interval '2 minutes', '${'a'.repeat(64)}',
          '01890d57-02d8-7cc1-98a1-123456789a3b', 1,
          statement_timestamp() + interval '3 minutes', statement_timestamp(),
          statement_timestamp()
        )
      `)).rejects.toThrow('workshop_upload_intents_deadline');
    });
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
        environment, state, declared_byte_length, declared_media_type, reserved_bytes,
        private_object_id, lease_id, lease_acquired_at, attempt_count,
        upload_deadline_at
      ) values (
        '${uploadIntentId}', '${clientRequestId}', '${profileId}',
        '${packageRecordId}', '${draftId}',
        'preview', 'processing', 1024, 'image/png', ${normalizedImageReservationBytes},
        '${privateObjectId}', '01890d57-02d8-7cc1-98a1-123456789ad9',
        now(), 1,
        now() + interval '3 minutes'
      );
      update workshop_profile_usage
      set private_blob_reserved_bytes = ${normalizedImageReservationBytes}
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
      set private_blob_reserved_bytes = 0,
          unpublished_private_blob_bytes = 4096
      where profile_id = '${profileId}';
      update workshop_image_upload_intents
      set reserved_bytes = 0, quota_released_at = statement_timestamp(),
          updated_at = statement_timestamp()
      where upload_intent_id = '${uploadIntentId}';
      update workshop_private_image_objects
      set state = 'active', blob_url = 'https://private.example/${privateObjectId}',
          etag = 'etag-1', unreferenced_at = statement_timestamp(),
          updated_at = statement_timestamp()
      where private_object_id = '${privateObjectId}';
      update workshop_image_upload_intents
      set state = 'ready',
          lease_id = null, lease_acquired_at = null,
          ready_at = statement_timestamp(),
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
          attached_at = statement_timestamp(),
          updated_at = statement_timestamp()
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
        environment, declared_byte_length, declared_media_type, reserved_bytes,
        private_object_id, upload_deadline_at
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789ad6', '${clientRequestId}', '${profileId}',
        '${packageRecordId}', '${draftId}',
        'preview', 1024, 'image/png', ${imageUploadPeakReservationBytes(1024)},
        '01890d57-02d8-7cc1-98a1-123456789ad7',
        now() + interval '3 minutes'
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
      ) values (
        '${otherWorkItemId}', '${otherPackageRecordId}', '${profileId}'
      );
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
      unpublished_private_blob_bytes: 4096,
      reference_count: 0,
      mutable_reference_count: 0,
      quota_released_at: null,
    }]);

    await database.exec(`
      update workshop_private_image_objects
      set state = 'pending_delete', pending_delete_at = unreferenced_at,
          delete_next_attempt_at = unreferenced_at,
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
      begin;
      update workshop_private_image_objects
      set delete_lease_id = '01890d57-02d8-7cc1-98a1-123456789ad8',
          delete_lease_acquired_at = pending_delete_at + interval '1 second',
          delete_lease_expires_at = pending_delete_at + interval '5 minutes',
          delete_attempt_count = 1, updated_at = clock_timestamp()
      where private_object_id = '${privateObjectId}';
      update workshop_profile_usage
      set unpublished_private_blob_bytes = unpublished_private_blob_bytes - 4096,
          updated_at = clock_timestamp()
      where profile_id = '${profileId}';
      update workshop_private_image_objects
      set state = 'deleted', deleted_at = pending_delete_at + interval '1 minute',
          quota_released_at = pending_delete_at + interval '1 minute',
          delete_lease_id = null, delete_lease_acquired_at = null,
          delete_lease_expires_at = null, delete_next_attempt_at = null,
          updated_at = clock_timestamp()
      where private_object_id = '${privateObjectId}';
      commit;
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
        environment, declared_byte_length, declared_media_type, reserved_bytes,
        private_object_id, upload_deadline_at
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789ba3',
        '01890d57-02d8-7cc1-98a1-123456789ba4', '${profileId}',
        '${packageRecordId}', '${draftId}', 'preview', 1024, 'image/png',
        ${imageUploadPeakReservationBytes(1024)},
        '01890d57-02d8-7cc1-98a1-123456789ba5',
        now() + interval '3 minutes'
      )
    `)).rejects.toThrow('Workshop unpublished quota ledger is inconsistent');

    await database.exec(`
      begin;
      insert into workshop_image_upload_intents (
        upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
        environment, declared_byte_length, declared_media_type, reserved_bytes,
        private_object_id, upload_deadline_at
      ) values (
        '${uploadIntentId}', '${clientRequestId}', '${profileId}',
        '${packageRecordId}', '${draftId}', 'preview', 1024, 'image/png',
        ${imageUploadPeakReservationBytes(1024)}, '${privateObjectId}',
        now() + interval '3 minutes'
      );
      update workshop_profile_usage
      set private_blob_reserved_bytes = ${imageUploadPeakReservationBytes(1024)},
        updated_at = statement_timestamp()
      where profile_id = '${profileId}';
      commit;
    `);
    const retained = await database.query<{
      declared_byte_length: number;
      declared_media_type: string;
      admission_seconds: number;
    }>(`
      select declared_byte_length::int,
        declared_media_type,
        extract(epoch from (upload_deadline_at - created_at))::int
          as admission_seconds
      from workshop_image_upload_intents
      where upload_intent_id = $1
    `, [uploadIntentId]);
    expect(retained.rows).toEqual([{
      declared_byte_length: 1024,
      declared_media_type: 'image/png',
      admission_seconds: 180,
    }]);

    await expect(database.exec(`
      update workshop_image_upload_intents
      set declared_byte_length = 2048
      where upload_intent_id = '${uploadIntentId}'
    `)).rejects.toThrow('Workshop image upload intent identity is immutable');

    await expect(database.exec(`
      insert into workshop_image_upload_intents (
        upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
        environment, declared_byte_length, declared_media_type, reserved_bytes,
        private_object_id, upload_deadline_at
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789ba6',
        '01890d57-02d8-7cc1-98a1-123456789ba7', '${profileId}',
        '${packageRecordId}', '${draftId}', 'preview', 1024, 'image/png',
        1024, '01890d57-02d8-7cc1-98a1-123456789ba8',
        now() + interval '3 minutes'
      )
    `)).rejects.toThrow('workshop_upload_intents_kind_reserved_bytes');

    await expect(database.exec(`
      insert into workshop_image_upload_intents (
        upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
        environment, declared_byte_length, declared_media_type, reserved_bytes,
        private_object_id, upload_deadline_at
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789ba9',
        '01890d57-02d8-7cc1-98a1-123456789baa', '${profileId}',
        '${packageRecordId}', '${draftId}', 'preview', 1024, 'image/png',
        ${imageUploadPeakReservationBytes(1024)},
        '01890d57-02d8-7cc1-98a1-123456789bab',
        now() + interval '3 minutes 1 second'
      )
    `)).rejects.toThrow('workshop_upload_intents_deadline');
  });

  it('shares content-addressed entry-content objects under their own invariants', async () => {
    const entryContentPath = (sha256: string) =>
      `packages/${packageRecordId}/entry-content/${sha256}.json`;
    const regexSha256 = 'a'.repeat(64);
    const firstEntryId = '01890d57-02d8-7cc1-98a1-123456789c01';
    const secondEntryId = '01890d57-02d8-7cc1-98a1-123456789c02';
    const assetId = '01890d57-02d8-7cc1-98a1-123456789c03';
    const scriptEntryId = '01890d57-02d8-7cc1-98a1-123456789c07';

    async function processEntryContentUpload(input: Readonly<{
      uploadIntentId: string;
      clientRequestId: string;
      privateObjectId: string;
      declaredByteLength: number;
    }>) {
      await database.exec(`
        begin;
        insert into workshop_image_upload_intents (
          upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
          environment, resource_kind, declared_byte_length, declared_media_type,
          reserved_bytes, private_object_id, upload_deadline_at
        ) values (
          '${input.uploadIntentId}', '${input.clientRequestId}', '${profileId}',
          '${packageRecordId}', '${draftId}', 'preview', 'regex_entry',
          ${input.declaredByteLength}, 'application/json', ${input.declaredByteLength},
          '${input.privateObjectId}', now() + interval '3 minutes'
        );
        update workshop_profile_usage
        set private_blob_reserved_bytes = private_blob_reserved_bytes
          + ${input.declaredByteLength}
        where profile_id = '${profileId}';
        commit;
        update workshop_image_upload_intents
        set state = 'processing', lease_id = '${input.clientRequestId.slice(0, -2)}ff',
            lease_acquired_at = now(), attempt_count = 1, updated_at = now()
        where upload_intent_id = '${input.uploadIntentId}';
      `);
    }

    async function storeFreshEntryContent(input: Readonly<{
      uploadIntentId: string;
      privateObjectId: string;
      sha256: string;
      byteLength: number;
      declaredByteLength: number;
    }>) {
      await database.exec(`
        begin;
        insert into workshop_private_image_objects (
          private_object_id, source_upload_intent_id, owner_profile_id, package_record_id,
          environment, resource_kind, pathname, blob_id, sha256, mime_type,
          normalizer_version, byte_length, entry_content_version
        ) values (
          '${input.privateObjectId}', '${input.uploadIntentId}', '${profileId}',
          '${packageRecordId}', 'preview', 'regex_entry', '${entryContentPath(input.sha256)}',
          'sha256:${input.sha256}', '${input.sha256}', 'application/json',
          'entry-content-canonical-json-v1', ${input.byteLength}, 2
        );
        update workshop_profile_usage
        set private_blob_reserved_bytes = private_blob_reserved_bytes
            - ${input.declaredByteLength},
          unpublished_private_blob_bytes = unpublished_private_blob_bytes
            + ${input.byteLength}
        where profile_id = '${profileId}';
        update workshop_image_upload_intents
        set reserved_bytes = 0, quota_released_at = statement_timestamp(),
            updated_at = statement_timestamp()
        where upload_intent_id = '${input.uploadIntentId}';
        update workshop_private_image_objects
        set state = 'active', blob_url = 'https://private.example/${input.privateObjectId}',
            etag = 'etag-${input.sha256.slice(0, 4)}', unreferenced_at = statement_timestamp(),
            updated_at = statement_timestamp()
        where private_object_id = '${input.privateObjectId}';
        update workshop_image_upload_intents
        set state = 'ready', resolved_private_object_id = '${input.privateObjectId}',
            lease_id = null, lease_acquired_at = null,
            ready_at = statement_timestamp(), updated_at = statement_timestamp()
        where upload_intent_id = '${input.uploadIntentId}';
        commit;
      `);
    }

    async function objectCounts(privateObjectId: string) {
      const result = await database.query<{
        reference_count: number;
        mutable_reference_count: number;
        unreferenced: boolean;
      }>(`
        select reference_count::int, mutable_reference_count::int,
          unreferenced_at is not null as unreferenced
        from workshop_private_image_objects
        where private_object_id = $1
      `, [privateObjectId]);
      return result.rows[0];
    }

    await expect(database.exec(`
      insert into workshop_image_upload_intents (
        upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
        environment, resource_kind, declared_byte_length, declared_media_type,
        reserved_bytes, private_object_id, upload_deadline_at
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789c04', '01890d57-02d8-7cc1-98a1-123456789c05',
        '${profileId}', '${packageRecordId}', '${draftId}', 'preview', 'regex_entry',
        512, 'application/json', ${imageUploadPeakReservationBytes(512)},
        '01890d57-02d8-7cc1-98a1-123456789c06', now() + interval '3 minutes'
      )
    `)).rejects.toThrow('workshop_upload_intents_kind_reserved_bytes');
    await expect(database.exec(`
      insert into workshop_image_upload_intents (
        upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
        environment, resource_kind, declared_byte_length, declared_media_type,
        reserved_bytes, private_object_id, upload_deadline_at
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789c04', '01890d57-02d8-7cc1-98a1-123456789c05',
        '${profileId}', '${packageRecordId}', '${draftId}', 'preview', 'script_entry',
        ${3 * 1024 * 1024 + 19 + 1}, 'application/json', ${3 * 1024 * 1024 + 19 + 1},
        '01890d57-02d8-7cc1-98a1-123456789c06', now() + interval '3 minutes'
      )
    `)).rejects.toThrow('workshop_upload_intents_kind_declared_shape');

    const firstUpload = {
      uploadIntentId: '01890d57-02d8-7cc1-98a1-123456789c10',
      clientRequestId: '01890d57-02d8-7cc1-98a1-123456789c11',
      privateObjectId: '01890d57-02d8-7cc1-98a1-123456789c12',
      declaredByteLength: 600,
    };
    await processEntryContentUpload(firstUpload);
    await expect(database.exec(`
      insert into workshop_private_image_objects (
        private_object_id, source_upload_intent_id, owner_profile_id, package_record_id,
        environment, resource_kind, pathname, blob_id, sha256, mime_type,
        normalizer_version, byte_length, entry_content_version
      ) values (
        '${firstUpload.privateObjectId}', '${firstUpload.uploadIntentId}', '${profileId}',
        '${packageRecordId}', 'preview', 'regex_entry',
        'packages/${packageRecordId}/drafts/${draftId}/${regexSha256}.json',
        'sha256:${regexSha256}', '${regexSha256}', 'application/json',
        'entry-content-canonical-json-v1', 512, 2
      )
    `)).rejects.toThrow('pathname is not content-addressed');
    await expect(database.exec(`
      insert into workshop_private_image_objects (
        private_object_id, source_upload_intent_id, owner_profile_id, package_record_id,
        environment, resource_kind, pathname, blob_id, sha256, mime_type,
        normalizer_version, width, height, byte_length, entry_content_version
      ) values (
        '${firstUpload.privateObjectId}', '${firstUpload.uploadIntentId}', '${profileId}',
        '${packageRecordId}', 'preview', 'regex_entry', '${entryContentPath(regexSha256)}',
        'sha256:${regexSha256}', '${regexSha256}', 'application/json',
        'entry-content-canonical-json-v1', 1, 1, 512, 2
      )
    `)).rejects.toThrow('workshop_private_images_kind_facets');
    await storeFreshEntryContent({
      ...firstUpload,
      sha256: regexSha256,
      byteLength: 512,
    });

    await database.exec(`
      insert into workshop_package_entry_identities (entry_id, package_record_id) values
        ('${firstEntryId}', '${packageRecordId}'),
        ('${secondEntryId}', '${packageRecordId}'),
        ('${scriptEntryId}', '${packageRecordId}');
      insert into workshop_package_asset_identities (asset_id, package_record_id)
      values ('${assetId}', '${packageRecordId}');
      insert into workshop_draft_entry_content_references (
        draft_id, entry_id, package_record_id, private_object_id, blob_id, resource_kind
      ) values
        ('${draftId}', '${firstEntryId}', '${packageRecordId}',
          '${firstUpload.privateObjectId}', 'sha256:${regexSha256}', 'regex_entry'),
        ('${draftId}', '${secondEntryId}', '${packageRecordId}',
          '${firstUpload.privateObjectId}', 'sha256:${regexSha256}', 'regex_entry');
    `);
    expect(await objectCounts(firstUpload.privateObjectId)).toEqual({
      reference_count: 2,
      mutable_reference_count: 2,
      unreferenced: false,
    });

    await expect(database.exec(`
      insert into workshop_draft_private_image_references (
        draft_id, asset_id, private_object_id, package_record_id
      ) values (
        '${draftId}', '${assetId}', '${firstUpload.privateObjectId}', '${packageRecordId}'
      )
    `)).rejects.toThrow('not active and referenceable');
    await expect(database.exec(`
      insert into workshop_draft_entry_content_references (
        draft_id, entry_id, package_record_id, private_object_id, blob_id, resource_kind
      ) values (
        '${draftId}', '${scriptEntryId}', '${packageRecordId}',
        '${firstUpload.privateObjectId}', 'sha256:${regexSha256}', 'script_entry'
      )
    `)).rejects.toThrow('workshop_draft_entry_content_object_fk');

    const reusedUpload = {
      uploadIntentId: '01890d57-02d8-7cc1-98a1-123456789c20',
      clientRequestId: '01890d57-02d8-7cc1-98a1-123456789c21',
      privateObjectId: '01890d57-02d8-7cc1-98a1-123456789c22',
      declaredByteLength: 512,
    };
    await processEntryContentUpload(reusedUpload);
    await expect(database.exec(`
      insert into workshop_private_image_objects (
        private_object_id, source_upload_intent_id, owner_profile_id, package_record_id,
        environment, resource_kind, pathname, blob_id, sha256, mime_type,
        normalizer_version, byte_length, entry_content_version
      ) values (
        '${reusedUpload.privateObjectId}', '${reusedUpload.uploadIntentId}', '${profileId}',
        '${packageRecordId}', 'preview', 'regex_entry', '${entryContentPath(regexSha256)}',
        'sha256:${regexSha256}', '${regexSha256}', 'application/json',
        'entry-content-canonical-json-v1', 512, 2
      )
    `)).rejects.toThrow('workshop_private_images_live_path_unique');
    await database.exec(`
      begin;
      update workshop_profile_usage
      set private_blob_reserved_bytes = private_blob_reserved_bytes - 512
      where profile_id = '${profileId}';
      update workshop_image_upload_intents
      set state = 'ready', reserved_bytes = 0, quota_released_at = statement_timestamp(),
          resolved_private_object_id = '${firstUpload.privateObjectId}',
          lease_id = null, lease_acquired_at = null,
          ready_at = statement_timestamp(), updated_at = statement_timestamp()
      where upload_intent_id = '${reusedUpload.uploadIntentId}';
      commit;
    `);
    await expect(database.exec(`
      update workshop_image_upload_intents
      set state = 'attached', attachment_fingerprint = '${'7'.repeat(64)}',
          attached_asset_id = '${assetId}', attached_draft_revision = 1,
          attached_at = statement_timestamp(), updated_at = statement_timestamp()
      where upload_intent_id = '${reusedUpload.uploadIntentId}'
    `)).rejects.toThrow('workshop_upload_intents_kind_attachment_shape');
    await database.exec(`
      update workshop_image_upload_intents
      set state = 'attached', attachment_fingerprint = '${'7'.repeat(64)}',
          attached_entry_id = '${secondEntryId}', attached_draft_revision = 0,
          attached_at = statement_timestamp(), updated_at = statement_timestamp()
      where upload_intent_id = '${reusedUpload.uploadIntentId}';
    `);
    await expect(database.exec(`
      update workshop_image_upload_intents
      set resolved_private_object_id = null
      where upload_intent_id = '${reusedUpload.uploadIntentId}'
    `)).rejects.toThrow('upload resolution is immutable');

    const usage = await database.query<{
      unpublished_private_blob_bytes: number;
      private_blob_reserved_bytes: number;
    }>(`
      select unpublished_private_blob_bytes::int, private_blob_reserved_bytes::int
      from workshop_profile_usage where profile_id = $1
    `, [profileId]);
    expect(usage.rows).toEqual([{
      unpublished_private_blob_bytes: 512,
      private_blob_reserved_bytes: 0,
    }]);

    await database.exec(`
      delete from workshop_draft_entry_content_references
      where draft_id = '${draftId}' and entry_id = '${firstEntryId}';
    `);
    expect(await objectCounts(firstUpload.privateObjectId)).toEqual({
      reference_count: 1,
      mutable_reference_count: 1,
      unreferenced: false,
    });
    await database.exec(`
      delete from workshop_draft_entry_content_references
      where draft_id = '${draftId}' and entry_id = '${secondEntryId}';
    `);
    expect(await objectCounts(firstUpload.privateObjectId)).toEqual({
      reference_count: 0,
      mutable_reference_count: 0,
      unreferenced: true,
    });

    await database.exec(`
      update workshop_private_image_objects
      set state = 'pending_delete', pending_delete_at = unreferenced_at,
          delete_next_attempt_at = unreferenced_at, updated_at = clock_timestamp()
      where private_object_id = '${firstUpload.privateObjectId}';
      update workshop_private_image_objects
      set delete_lease_id = '01890d57-02d8-7cc1-98a1-123456789c0f',
          delete_lease_acquired_at = pending_delete_at,
          delete_lease_expires_at = pending_delete_at + interval '5 minutes',
          delete_attempt_count = 1, updated_at = clock_timestamp()
      where private_object_id = '${firstUpload.privateObjectId}';
      begin;
      update workshop_profile_usage
      set unpublished_private_blob_bytes = unpublished_private_blob_bytes - 512
      where profile_id = '${profileId}';
      update workshop_private_image_objects
      set state = 'deleted', deleted_at = statement_timestamp(),
          quota_released_at = statement_timestamp(),
          delete_lease_id = null, delete_lease_acquired_at = null,
          delete_lease_expires_at = null, delete_next_attempt_at = null,
          updated_at = statement_timestamp()
      where private_object_id = '${firstUpload.privateObjectId}';
      commit;
    `);

    const reuploaded = {
      uploadIntentId: '01890d57-02d8-7cc1-98a1-123456789c30',
      clientRequestId: '01890d57-02d8-7cc1-98a1-123456789c31',
      privateObjectId: '01890d57-02d8-7cc1-98a1-123456789c32',
      declaredByteLength: 512,
    };
    await processEntryContentUpload(reuploaded);
    await storeFreshEntryContent({
      ...reuploaded,
      sha256: regexSha256,
      byteLength: 512,
    });
    await database.exec(`
      insert into workshop_draft_entry_content_references (
        draft_id, entry_id, package_record_id, private_object_id, blob_id, resource_kind
      ) values (
        '${draftId}', '${firstEntryId}', '${packageRecordId}',
        '${reuploaded.privateObjectId}', 'sha256:${regexSha256}', 'regex_entry'
      );
    `);
    await database.exec(
      `delete from workshop_packages where package_record_id = '${packageRecordId}'`,
    );
    const afterPackageDeletion = await database.query<{
      package_record_id: string | null;
      reference_count: number;
      remaining_references: number;
    }>(`
      select object.package_record_id, object.reference_count::int,
        (select count(*)::int from workshop_draft_entry_content_references)
          as remaining_references
      from workshop_private_image_objects as object
      where object.private_object_id = $1
    `, [reuploaded.privateObjectId]);
    expect(afterPackageDeletion.rows).toEqual([{
      package_record_id: null,
      reference_count: 0,
      remaining_references: 0,
    }]);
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
        environment, state, declared_byte_length, declared_media_type, reserved_bytes,
        private_object_id, lease_id, lease_acquired_at, attempt_count,
        upload_deadline_at
      ) values (
        '${uploadIntentId}', '${clientRequestId}', '${profileId}',
        '${packageRecordId}', '${draftId}',
        'preview', 'processing', 2048, 'image/webp', ${normalizedImageReservationBytes},
        '${privateObjectId}', '01890d57-02d8-7cc1-98a1-123456789ae9',
        now(), 1,
        now() + interval '3 minutes'
      );
      update workshop_profile_usage
      set private_blob_reserved_bytes = ${normalizedImageReservationBytes}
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
      set private_blob_reserved_bytes = 0,
          unpublished_private_blob_bytes = 2048
      where profile_id = '${profileId}';
      update workshop_image_upload_intents
      set reserved_bytes = 0, quota_released_at = statement_timestamp(),
          updated_at = statement_timestamp()
      where upload_intent_id = '${uploadIntentId}';
      update workshop_private_image_objects
      set state = 'active', blob_url = 'https://private.example/${privateObjectId}',
          etag = 'etag-2', unreferenced_at = statement_timestamp(),
          updated_at = statement_timestamp()
      where private_object_id = '${privateObjectId}';
      update workshop_image_upload_intents
      set state = 'ready',
          lease_id = null, lease_acquired_at = null,
          ready_at = statement_timestamp(),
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
    const plannedSha256 = '8'.repeat(64);
    await database.exec(`
      insert into workshop_image_upload_intents (
        upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
        environment, state, declared_byte_length, declared_media_type, reserved_bytes,
        private_object_id, lease_id, lease_acquired_at, attempt_count,
        upload_deadline_at
      ) values (
        '${plannedUploadIntentId}', '01890d57-02d8-7cc1-98a1-123456789af5', '${profileId}',
        '${packageRecordId}', '${draftId}', 'preview', 'processing',
        4096, 'image/png', ${normalizedImageReservationBytes},
        '${plannedPrivateObjectId}', '01890d57-02d8-7cc1-98a1-123456789af9',
        now(), 1,
        now() + interval '3 minutes'
      );
      update workshop_profile_usage
      set private_blob_reserved_bytes = ${normalizedImageReservationBytes}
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
      update workshop_profile_usage
      set private_blob_reserved_bytes = 0,
          unpublished_private_blob_bytes = 6144
      where profile_id = '${profileId}';
      update workshop_image_upload_intents
      set reserved_bytes = 0, quota_released_at = statement_timestamp(),
          updated_at = statement_timestamp()
      where upload_intent_id = '${plannedUploadIntentId}';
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
      quota_released_at: null,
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

    const retainedCreationIntent = await database.query<{
      package_record_id: string | null;
      work_item_id: string | null;
    }>(`
      select package_record_id, work_item_id
      from workshop_package_creation_intents
      where created_by_profile_id = $1 and client_request_id = $2
    `, [profileId, workItemId]);
    expect(retainedCreationIntent.rows).toEqual([{
      package_record_id: null,
      work_item_id: null,
    }]);

    const retainedPlanned = await database.query<{
      package_record_id: string | null;
      state: string;
      reserved_bytes: number;
      unpublished_private_blob_bytes: number;
      private_blob_reserved_bytes: number;
    }>(`
      select object.package_record_id, object.state,
             intent.reserved_bytes::int,
             usage.unpublished_private_blob_bytes::int,
             usage.private_blob_reserved_bytes::int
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
      reserved_bytes: 0,
      unpublished_private_blob_bytes: 6144,
      private_blob_reserved_bytes: 0,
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
      set state = 'pending_delete', pending_delete_at = statement_timestamp(),
          delete_next_attempt_at = statement_timestamp(), updated_at = statement_timestamp()
      where private_object_id = '${plannedPrivateObjectId}';
      update workshop_image_upload_intents
      set state = 'expired', lease_id = null, lease_acquired_at = null,
          expired_at = statement_timestamp(),
          updated_at = statement_timestamp()
      where upload_intent_id = '${plannedUploadIntentId}';
      commit;
    `);
    await expect(database.exec(`
      update workshop_private_image_objects
      set state = 'deleted', deleted_at = statement_timestamp(),
          quota_released_at = statement_timestamp(), delete_next_attempt_at = null,
          updated_at = statement_timestamp()
      where private_object_id = '${plannedPrivateObjectId}'
    `)).rejects.toThrow('current delete lease');
    await database.exec(`
      update workshop_private_image_objects
      set delete_lease_id = '01890d57-02d8-7cc1-98a1-123456789af8',
          delete_lease_acquired_at = pending_delete_at,
          delete_lease_expires_at = pending_delete_at + interval '5 minutes',
          delete_attempt_count = 1
      where private_object_id = '${plannedPrivateObjectId}';
      begin;
      update workshop_profile_usage
      set unpublished_private_blob_bytes = unpublished_private_blob_bytes - 4096,
          updated_at = clock_timestamp()
      where profile_id = '${profileId}';
      update workshop_private_image_objects
      set state = 'deleted', deleted_at = statement_timestamp(),
          quota_released_at = statement_timestamp(),
          delete_lease_id = null, delete_lease_acquired_at = null,
          delete_lease_expires_at = null, delete_failure_code = null,
          delete_next_attempt_at = null,
          updated_at = statement_timestamp()
      where private_object_id = '${plannedPrivateObjectId}';
      commit;
    `);
    const cleanupLedger = await database.query<{
      state: string;
      reserved_bytes: number;
      unpublished_private_blob_bytes: number;
      private_blob_reserved_bytes: number;
      quota_released_at: Date | null;
      delete_next_attempt_at: Date | null;
    }>(`
      select object.state, intent.reserved_bytes::int,
             usage.unpublished_private_blob_bytes::int,
             usage.private_blob_reserved_bytes::int,
             object.quota_released_at,
             object.delete_next_attempt_at
      from workshop_private_image_objects as object
      join workshop_image_upload_intents as intent
        on intent.upload_intent_id = object.source_upload_intent_id
      join workshop_profile_usage as usage
        on usage.profile_id = object.owner_profile_id
      where object.private_object_id = $1
    `, [plannedPrivateObjectId]);
    expect(cleanupLedger.rows).toEqual([{
      state: 'deleted',
      reserved_bytes: 0,
      unpublished_private_blob_bytes: 2048,
      private_blob_reserved_bytes: 0,
      quota_released_at: expect.any(Date),
      delete_next_attempt_at: null,
    }]);
    await expect(database.exec(`
      update workshop_private_image_objects
      set delete_lease_id = '01890d57-02d8-7cc1-98a1-123456789af6',
          delete_lease_acquired_at = deleted_at + interval '1 minute',
          delete_lease_expires_at = deleted_at + interval '6 minutes',
          delete_attempt_count = 2
      where private_object_id = '${plannedPrivateObjectId}'
    `)).rejects.toThrow('workshop_private_images_delete_lease_shape');
  });
});
