import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it } from 'vitest';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { createWorkshopPGliteTestDatabase } from '@daoyuan/database/testing/workshop/pglite';

import {
  createDrizzleOperatorRoleGrantPersistence,
} from './publisher-administration/drizzle-persistence';
import {
  createWorkshopOperatorRoleGrantService,
  WORKSHOP_OPERATOR_ROLE_GRANT_REASON,
} from './operator-role-grant';

const adminProfileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const targetProfileId = '01890d57-02d8-7cc1-98a1-123456789abd';
const bootstrapGrantId = '01890d57-02d8-7cc1-98a1-123456789abe';
const adminPublisherId = `pub_v1_${'a'.repeat(32)}`;
const targetPublisherId = `pub_v1_${'b'.repeat(32)}`;
const firstMutationId = '0198a111-2222-7333-8444-555555555551';
const firstRoleGrantId = '0198a111-2222-7333-8444-555555555552';
const secondMutationId = '0198a111-2222-7333-8444-555555555553';
const secondRoleGrantId = '0198a111-2222-7333-8444-555555555554';
const occurredAt = new Date('2030-07-22T05:00:00.000Z');

const openDatabases: WorkshopPGliteTestDatabase[] = [];

async function seedProfile(
  database: PGlite,
  profile: Readonly<{
    profileId: string;
    publisherId: string;
    subjectKeyHex: string;
    username: string;
  }>,
): Promise<void> {
  await database.query(`
    insert into workshop_publisher_profiles (
      profile_id, discord_subject_key, publisher_id,
      last_known_username, last_known_display_name
    ) values ($1, $2, $3, $4, $4)
  `, [
    profile.profileId,
    `dsk_v1_${profile.subjectKeyHex.repeat(64)}`,
    profile.publisherId,
    profile.username,
  ]);
  await database.query(
    'insert into workshop_profile_usage (profile_id) values ($1)',
    [profile.profileId],
  );
}

async function createHarness(withBootstrap = true) {
  const testDatabase = await createWorkshopPGliteTestDatabase();
  openDatabases.push(testDatabase);
  await seedProfile(testDatabase.database, {
    profileId: adminProfileId,
    publisherId: adminPublisherId,
    subjectKeyHex: 'a',
    username: 'admin',
  });
  await seedProfile(testDatabase.database, {
    profileId: targetProfileId,
    publisherId: targetPublisherId,
    subjectKeyHex: 'b',
    username: 'target',
  });
  if (withBootstrap) {
    await testDatabase.database.query(`
      insert into workshop_role_grants (
        role_grant_id, profile_id, role, grant_source
      ) values ($1, $2, 'admin', 'bootstrap')
    `, [bootstrapGrantId, adminProfileId]);
  }
  return testDatabase;
}

async function countRows(database: PGlite, table: string): Promise<number> {
  const result = await database.query<{ count: bigint }>(
    `select count(*) as count from ${table}`,
    [],
    { rowMode: 'object' },
  );
  return Number(result.rows[0]?.count ?? 0);
}

afterEach(async () => {
  await Promise.all(openDatabases.splice(0).map((database) => database.close()));
});

describe('Drizzle Workshop operator role grants', () => {
  it('grants moderator and admin with null operator actors and immutable audits', async () => {
    const { database, execute } = await createHarness();
    const ids = [
      firstMutationId,
      firstRoleGrantId,
      secondMutationId,
      secondRoleGrantId,
    ][Symbol.iterator]();
    const service = createWorkshopOperatorRoleGrantService(
      createDrizzleOperatorRoleGrantPersistence(),
      () => ids.next().value!,
      () => occurredAt,
    );
    const grant = (role: 'moderator' | 'admin') => execute(
      (workshopDatabase) => workshopDatabase.transaction(
        (transaction) => service.grantRole(transaction, {
          apply: true,
          role,
          targetPublisherId,
        }),
      ),
    );

    await expect(grant('moderator')).resolves.toMatchObject({
      changed: true,
      mode: 'applied',
      mutationId: firstMutationId,
      roles: ['moderator'],
      securityRevision: 1,
    });
    await expect(grant('admin')).resolves.toMatchObject({
      changed: true,
      mode: 'applied',
      mutationId: secondMutationId,
      roles: ['moderator', 'admin'],
      securityRevision: 2,
    });
    await expect(grant('admin')).resolves.toMatchObject({
      changed: false,
      mode: 'unchanged',
      mutationId: null,
      roles: ['moderator', 'admin'],
      securityRevision: 2,
    });

    const grants = await database.query<{
      grant_source: string;
      granted_by_profile_id: string | null;
      role: string;
    }>(`
      select role, grant_source, granted_by_profile_id
      from workshop_role_grants
      where profile_id = $1
      order by role
    `, [targetProfileId], { rowMode: 'object' });
    expect(grants.rows).toEqual([{
      role: 'moderator',
      grant_source: 'operator',
      granted_by_profile_id: null,
    }, {
      role: 'admin',
      grant_source: 'operator',
      granted_by_profile_id: null,
    }]);

    const audit = await database.query<{
      actor_profile_id: string | null;
      after_roles: string;
      before_roles: string;
      event_id: string;
      event_type: string;
      reason: string;
      role: string;
    }>(`
      select event_id, event_type, actor_profile_id,
        details_envelope -> 'data' ->> 'role' as role,
        details_envelope -> 'data' ->> 'reason' as reason,
        (details_envelope -> 'data' -> 'before' -> 'roles')::text as before_roles,
        (details_envelope -> 'data' -> 'after' -> 'roles')::text as after_roles
      from workshop_security_audit_events
      where subject_profile_id = $1
      order by event_id
    `, [targetProfileId], { rowMode: 'object' });
    expect(audit.rows).toEqual([{
      event_id: firstMutationId,
      event_type: 'workshop.publisher_role_granted',
      actor_profile_id: null,
      role: 'moderator',
      reason: WORKSHOP_OPERATOR_ROLE_GRANT_REASON,
      before_roles: '[]',
      after_roles: '["moderator"]',
    }, {
      event_id: secondMutationId,
      event_type: 'workshop.publisher_role_granted',
      actor_profile_id: null,
      role: 'admin',
      reason: WORKSHOP_OPERATOR_ROLE_GRANT_REASON,
      before_roles: '["moderator"]',
      after_roles: '["moderator", "admin"]',
    }]);
    expect(await countRows(database, 'workshop_security_audit_events')).toBe(2);
  });

  it('refuses operator grants before the one-time admin bootstrap', async () => {
    const { database, execute } = await createHarness(false);
    const service = createWorkshopOperatorRoleGrantService(
      createDrizzleOperatorRoleGrantPersistence(),
    );

    await expect(execute(
      (workshopDatabase) => workshopDatabase.transaction(
        (transaction) => service.grantRole(transaction, {
          apply: true,
          role: 'admin',
          targetPublisherId,
        }),
      ),
    )).rejects.toMatchObject({ code: 'BOOTSTRAP_REQUIRED' });
    expect(await countRows(database, 'workshop_role_grants')).toBe(0);
    expect(await countRows(database, 'workshop_security_audit_events')).toBe(0);
    const profile = await database.query<{ security_revision: bigint }>(`
      select security_revision from workshop_publisher_profiles
      where profile_id = $1
    `, [targetProfileId], { rowMode: 'object' });
    expect(Number(profile.rows[0]?.security_revision)).toBe(0);
  });
});
