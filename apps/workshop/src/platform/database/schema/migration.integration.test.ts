import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';

const workshopRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../');
const migrationDirectory = resolve(workshopRoot, 'drizzle');
const migrationName = readdirSync(migrationDirectory).find((name) => name.endsWith('.sql'))!;
const migrationSql = readFileSync(resolve(migrationDirectory, migrationName), 'utf8');

const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789abd';
const workItemId = '01890d57-02d8-7cc1-98a1-123456789abe';
const draftId = '01890d57-02d8-7cc1-98a1-123456789abf';
const publisherId = `pub_v1_${'a'.repeat(32)}`;

let database: PGlite;

beforeAll(async () => {
  database = new PGlite();
  await database.exec(migrationSql);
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

afterAll(async () => {
  await database.close();
});

describe('Workshop PostgreSQL foundation', () => {
  it('executes the committed migration and derives immutable public identity', async () => {
    const result = await database.query<{ package_id: string }>(
      'select package_id from workshop_packages where package_record_id = $1',
      [packageRecordId],
    );
    expect(result.rows).toEqual([{ package_id: `mod:${publisherId}.snow` }]);
    await expect(database.exec(
      `update workshop_packages set slug = 'renamed' where package_record_id = '${packageRecordId}'`,
    )).rejects.toThrow('Workshop package identity is immutable');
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

  it('allows one audited role revocation but prevents history rewriting', async () => {
    const grantId = '01890d57-02d8-7cc1-98a1-123456789ac1';
    await database.exec(`
      insert into workshop_role_grants (
        role_grant_id, profile_id, role, grant_source
      ) values ('${grantId}', '${profileId}', 'admin', 'bootstrap');
      update workshop_role_grants
      set revoked_at = now(), revoked_by_profile_id = '${profileId}'
      where role_grant_id = '${grantId}';
    `);
    await expect(database.exec(`
      update workshop_role_grants set role = 'moderator' where role_grant_id = '${grantId}'
    `)).rejects.toThrow('role grant identity is immutable');
  });
});
