import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { createWorkshopPGliteTestDatabase } from '@daoyuan/database/testing/workshop/pglite';

import { createDrizzleAdminBootstrapPersistence } from './drizzle-rbac-persistence';
import { createWorkshopAdminBootstrapService } from './rbac-service';

const adminProfileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const targetProfileId = '01890d57-02d8-7cc1-98a1-123456789abd';
const adminPublisherId = `pub_v1_${'a'.repeat(32)}`;
const targetPublisherId = `pub_v1_${'b'.repeat(32)}`;

const openDatabases: WorkshopPGliteTestDatabase[] = [];

async function seedProfile(
  database: PGlite,
  profile: Readonly<{
    profileId: string;
    publisherId: string;
    subjectKeyHex: string;
    username: string;
    status?: 'active' | 'banned';
  }>,
) {
  await database.query(`
    insert into workshop_publisher_profiles (
      profile_id, discord_subject_key, publisher_id,
      last_known_username, last_known_display_name, status
    ) values ($1, $2, $3, $4, $4, $5)
  `, [
    profile.profileId,
    `dsk_v1_${profile.subjectKeyHex.repeat(64)}`,
    profile.publisherId,
    profile.username,
    profile.status ?? 'active',
  ]);
  await database.query(
    'insert into workshop_profile_usage (profile_id) values ($1)',
    [profile.profileId],
  );
}

async function createHarness() {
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

describe('Drizzle Workshop RBAC persistence', () => {
  it('bootstraps exactly one existing active profile and writes its audit event', async () => {
    const { database, execute } = await createHarness();
    const service = createWorkshopAdminBootstrapService(
      createDrizzleAdminBootstrapPersistence(execute),
    );

    await expect(service.bootstrapAdmin({ targetPublisherId: adminPublisherId }))
      .resolves.toMatchObject({ targetProfileId: adminProfileId });
    await expect(service.bootstrapAdmin({ targetPublisherId }))
      .rejects.toMatchObject({
        code: 'BOOTSTRAP_ALREADY_COMPLETED',
      } satisfies Partial<WorkshopIdentityError>);

    const bootstrapAudit = await database.query<{
      actor_profile_id: string | null;
      event_type: string;
      action: string;
    }>(`
      select actor_profile_id, event_type,
        details_envelope -> 'data' ->> 'action' as action
      from workshop_security_audit_events
    `, [], { rowMode: 'object' });
    expect(bootstrapAudit.rows).toEqual([{
      actor_profile_id: null,
      event_type: 'workshop.bootstrap_admin',
      action: 'bootstrap_admin',
    }]);
  });

  it('rejects bootstrap for missing or banned profiles without partial writes', async () => {
    const { database, execute } = await createHarness();
    const service = createWorkshopAdminBootstrapService(
      createDrizzleAdminBootstrapPersistence(execute),
    );

    await expect(service.bootstrapAdmin({
      targetPublisherId: `pub_v1_${'f'.repeat(32)}`,
    })).rejects.toMatchObject({
      code: 'TARGET_PROFILE_NOT_FOUND',
    } satisfies Partial<WorkshopIdentityError>);
    await database.query(
      "update workshop_publisher_profiles set status = 'banned' where profile_id = $1",
      [targetProfileId],
    );
    await expect(service.bootstrapAdmin({ targetPublisherId }))
      .rejects.toMatchObject({
        code: 'PROFILE_BANNED',
      } satisfies Partial<WorkshopIdentityError>);

    expect(await countRows(database, 'workshop_role_grants')).toBe(0);
    expect(await countRows(database, 'workshop_security_audit_events')).toBe(0);
  });

  it('inspects an eligible bootstrap target without allocating or writing', async () => {
    const { database, execute } = await createHarness();
    const generateId = vi.fn(() => '01890d57-02d8-7cc1-98a1-123456789abf');
    const service = createWorkshopAdminBootstrapService(
      createDrizzleAdminBootstrapPersistence(execute),
      generateId,
    );

    await expect(service.inspectBootstrapAdmin({ targetPublisherId }))
      .resolves.toEqual({ targetProfileId });
    expect(generateId).not.toHaveBeenCalled();
    expect(await countRows(database, 'workshop_role_grants')).toBe(0);
    expect(await countRows(database, 'workshop_security_audit_events')).toBe(0);
  });
});
