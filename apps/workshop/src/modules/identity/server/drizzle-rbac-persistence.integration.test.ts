import { WorkshopIdentityError } from '@/modules/identity/domain';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

import {
  createDrizzleWorkshopAdminBootstrapPersistence,
  createDrizzleWorkshopRbacPersistence,
} from './drizzle-rbac-persistence';
import {
  createWorkshopAdminBootstrapService,
  createWorkshopRbacService,
} from './rbac-service';

const adminProfileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const targetProfileId = '01890d57-02d8-7cc1-98a1-123456789abd';
const secondProfileId = '01890d57-02d8-7cc1-98a1-123456789abe';
const initialAdminGrantId = '01890d57-02d8-7cc1-98a1-123456789abf';
const adminPublisherId = `pub_v1_${'a'.repeat(32)}`;
const targetPublisherId = `pub_v1_${'b'.repeat(32)}`;
const secondPublisherId = `pub_v1_${'c'.repeat(32)}`;

type Harness = Readonly<{
  database: PGlite;
  execute: WorkshopPGliteTestDatabase['execute'];
  service: ReturnType<typeof createWorkshopRbacService>;
}>;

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

async function createHarness(options: Readonly<{ withAdmin?: boolean }> = {}): Promise<Harness> {
  const testDatabase = await createWorkshopPGliteTestDatabase();
  openDatabases.push(testDatabase);
  const { database, execute } = testDatabase;
  await seedProfile(database, {
    profileId: adminProfileId,
    publisherId: adminPublisherId,
    subjectKeyHex: 'a',
    username: 'admin',
  });
  await seedProfile(database, {
    profileId: targetProfileId,
    publisherId: targetPublisherId,
    subjectKeyHex: 'b',
    username: 'target',
  });
  await seedProfile(database, {
    profileId: secondProfileId,
    publisherId: secondPublisherId,
    subjectKeyHex: 'c',
    username: 'second',
  });
  if (options.withAdmin ?? true) {
    await database.query(`
      insert into workshop_role_grants (
        role_grant_id, profile_id, role, grant_source
      ) values ($1, $2, 'admin', 'bootstrap')
    `, [initialAdminGrantId, adminProfileId]);
  }

  return {
    database,
    execute,
    service: createWorkshopRbacService(createDrizzleWorkshopRbacPersistence(execute)),
  };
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
  it('writes one versioned audit event for each effective role mutation', async () => {
    const { database, service } = await createHarness();

    const granted = await service.grantRole({
      actorProfileId: adminProfileId,
      targetPublisherId,
      role: 'moderator',
    });
    expect(granted).toMatchObject({ changed: true, role: 'moderator' });
    const duplicateGrant = await service.grantRole({
      actorProfileId: adminProfileId,
      targetPublisherId,
      role: 'moderator',
    });
    expect(duplicateGrant).toMatchObject({
      changed: false,
      role: 'moderator',
      roleGrantId: granted.roleGrantId,
    });
    await expect(service.revokeRole({
      actorProfileId: adminProfileId,
      targetPublisherId,
      role: 'moderator',
    })).resolves.toMatchObject({ changed: true, role: 'moderator' });
    await expect(service.revokeRole({
      actorProfileId: adminProfileId,
      targetPublisherId,
      role: 'moderator',
    })).resolves.toMatchObject({ changed: false, roleGrantId: null });
    const regranted = await service.grantRole({
      actorProfileId: adminProfileId,
      targetPublisherId,
      role: 'moderator',
    });
    expect(regranted).toMatchObject({ changed: true, role: 'moderator' });
    expect(regranted.roleGrantId).not.toBe(granted.roleGrantId);

    const audit = await database.query<{
      event_type: string;
      schema_version: number;
      action: string;
    }>(`
      select event_type,
        (details_envelope ->> 'schemaVersion')::integer as schema_version,
        details_envelope -> 'data' ->> 'action' as action
      from workshop_security_audit_events
      order by event_type
    `, [], { rowMode: 'object' });
    expect(audit.rows).toEqual([
      {
        event_type: 'workshop.role_granted',
        schema_version: 1,
        action: 'role_granted',
      },
      {
        event_type: 'workshop.role_granted',
        schema_version: 1,
        action: 'role_granted',
      },
      {
        event_type: 'workshop.role_revoked',
        schema_version: 1,
        action: 'role_revoked',
      },
    ]);
    const roleHistory = await database.query<{ count: bigint }>(`
      select count(*) as count from workshop_role_grants
      where profile_id = $1 and role = 'moderator'
    `, [targetProfileId], { rowMode: 'object' });
    expect(Number(roleHistory.rows[0]?.count)).toBe(2);
  });

  it('does not audit an idempotent status mutation', async () => {
    const { database, service } = await createHarness();

    await expect(service.setProfileStatus({
      actorProfileId: adminProfileId,
      targetPublisherId,
      status: 'active',
    })).resolves.toEqual({
      targetProfileId,
      status: 'active',
      changed: false,
    });
    expect(await countRows(database, 'workshop_security_audit_events')).toBe(0);
  });

  it('re-reads active role grants inside the mutation transaction', async () => {
    const { database, service } = await createHarness();
    await database.query(`
      update workshop_role_grants
      set revoked_at = now(), revoked_by_profile_id = $1
      where role_grant_id = $2
    `, [adminProfileId, initialAdminGrantId]);

    await expect(service.grantRole({
      actorProfileId: adminProfileId,
      targetPublisherId,
      role: 'moderator',
    })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    } satisfies Partial<WorkshopIdentityError>);
    expect(await countRows(database, 'workshop_security_audit_events')).toBe(0);
  });

  it('treats banned as a total gate while retaining role history', async () => {
    const { database, service } = await createHarness();

    await service.grantRole({
      actorProfileId: adminProfileId,
      targetPublisherId: secondPublisherId,
      role: 'admin',
    });
    await expect(service.setProfileStatus({
      actorProfileId: adminProfileId,
      targetPublisherId: adminPublisherId,
      status: 'banned',
    })).resolves.toMatchObject({ changed: true, status: 'banned' });
    await expect(service.grantRole({
      actorProfileId: adminProfileId,
      targetPublisherId,
      role: 'admin',
    })).rejects.toMatchObject({
      code: 'PROFILE_BANNED',
    } satisfies Partial<WorkshopIdentityError>);

    expect(await countRows(database, 'workshop_role_grants')).toBe(2);
    expect(await countRows(database, 'workshop_security_audit_events')).toBe(2);
  });

  it('keeps a target role active while the profile is banned and after restoration', async () => {
    const { database, service } = await createHarness();
    await service.grantRole({
      actorProfileId: adminProfileId,
      targetPublisherId,
      role: 'moderator',
    });
    await service.setProfileStatus({
      actorProfileId: adminProfileId,
      targetPublisherId,
      status: 'banned',
    });
    await service.setProfileStatus({
      actorProfileId: adminProfileId,
      targetPublisherId,
      status: 'active',
    });

    const result = await database.query<{ status: string; role: string }>(`
      select profile.status, grant_row.role
      from workshop_publisher_profiles profile
      join workshop_role_grants grant_row on grant_row.profile_id = profile.profile_id
      where profile.profile_id = $1 and grant_row.revoked_at is null
    `, [targetProfileId], { rowMode: 'object' });
    expect(result.rows).toEqual([{ status: 'active', role: 'moderator' }]);
  });

  it('rolls back a role grant when its audit insert fails', async () => {
    const { database, execute, service } = await createHarness();
    await service.grantRole({
      actorProfileId: adminProfileId,
      targetPublisherId,
      role: 'moderator',
    });
    await service.revokeRole({
      actorProfileId: adminProfileId,
      targetPublisherId,
      role: 'moderator',
    });
    const auditResult = await database.query<{ event_id: string }>(`
      select event_id from workshop_security_audit_events
      where event_type = 'workshop.role_granted'
    `, [], { rowMode: 'object' });
    const duplicateAuditId = auditResult.rows[0]!.event_id;
    const generatedIds = [
      '0198a111-2222-7333-8444-555555555551',
      duplicateAuditId,
    ][Symbol.iterator]();
    const collidingService = createWorkshopRbacService(
      createDrizzleWorkshopRbacPersistence(execute),
      () => generatedIds.next().value!,
    );

    await expect(collidingService.grantRole({
      actorProfileId: adminProfileId,
      targetPublisherId,
      role: 'moderator',
    })).rejects.toBeDefined();

    const activeGrants = await database.query<{ count: bigint }>(`
      select count(*) as count from workshop_role_grants
      where profile_id = $1 and role = 'moderator' and revoked_at is null
    `, [targetProfileId], { rowMode: 'object' });
    expect(Number(activeGrants.rows[0]?.count)).toBe(0);
    expect(await countRows(database, 'workshop_security_audit_events')).toBe(2);
  });

  it('bootstraps exactly one existing active profile and preserves historical completion', async () => {
    const { database, service } = await createHarness({ withAdmin: false });
    await expect(service.bootstrapAdmin({ targetPublisherId: adminPublisherId }))
      .resolves.toMatchObject({ targetProfileId: adminProfileId });
    await service.grantRole({
      actorProfileId: adminProfileId,
      targetPublisherId: secondPublisherId,
      role: 'admin',
    });
    await service.revokeRole({
      actorProfileId: adminProfileId,
      targetPublisherId: adminPublisherId,
      role: 'admin',
    });
    await expect(service.bootstrapAdmin({ targetPublisherId: secondPublisherId }))
      .rejects.toMatchObject({
        code: 'BOOTSTRAP_ALREADY_COMPLETED',
      } satisfies Partial<WorkshopIdentityError>);

    const bootstrapAudit = await database.query<{
      actor_profile_id: string | null;
      action: string;
    }>(`
      select actor_profile_id, details_envelope -> 'data' ->> 'action' as action
      from workshop_security_audit_events
      where event_type = 'workshop.bootstrap_admin'
    `, [], { rowMode: 'object' });
    expect(bootstrapAudit.rows).toEqual([{
      actor_profile_id: null,
      action: 'bootstrap_admin',
    }]);
  });

  it('rejects bootstrap for missing or banned profiles without partial writes', async () => {
    const { database, service } = await createHarness({ withAdmin: false });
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
    const { database, execute } = await createHarness({ withAdmin: false });
    const generateId = vi.fn(() => initialAdminGrantId);
    const service = createWorkshopAdminBootstrapService(
      createDrizzleWorkshopAdminBootstrapPersistence(execute),
      generateId,
    );

    await expect(service.inspectBootstrapAdmin({
      targetPublisherId,
    })).resolves.toEqual({ targetProfileId });
    expect(generateId).not.toHaveBeenCalled();
    expect(await countRows(database, 'workshop_role_grants')).toBe(0);
    expect(await countRows(database, 'workshop_security_audit_events')).toBe(0);
  });
});
