import { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789abd';
const workItemId = '01890d57-02d8-7cc1-98a1-123456789abe';
const draftId = '01890d57-02d8-7cc1-98a1-123456789abf';
const publisherId = `pub_v1_${'a'.repeat(32)}`;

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
    expect(migrations.rows[0]?.count).toBeGreaterThanOrEqual(2);
    const result = await database.query<{ package_id: string }>(
      'select package_id from workshop_packages where package_record_id = $1',
      [packageRecordId],
    );
    expect(result.rows).toEqual([{ package_id: `mod:${publisherId}.snow` }]);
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
      set content_envelope = '{"schemaVersion":1,"data":{"name":"changed"}}',
          content_hash = '${'d'.repeat(64)}', payload_bytes = 45
      where draft_id = '${draftId}'
    `)).rejects.toThrow('must increment revision exactly once');

    await database.exec(`
      update workshop_authoring_drafts
      set revision = 1,
          content_envelope = '{"schemaVersion":1,"data":{"name":"changed"}}',
          content_hash = '${'d'.repeat(64)}', payload_bytes = 45,
          updated_at = now()
      where draft_id = '${draftId}';
      update workshop_authoring_drafts set frozen_at = now() where draft_id = '${draftId}';
    `);
    await expect(database.exec(`
      update workshop_authoring_drafts
      set revision = 2,
          content_envelope = '{"schemaVersion":1,"data":{"name":"again"}}',
          content_hash = '${'e'.repeat(64)}', payload_bytes = 43,
          updated_at = now()
      where draft_id = '${draftId}'
    `)).rejects.toThrow('Frozen Workshop drafts are immutable');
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
});
