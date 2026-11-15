import {
  WORKSHOP_PUBLISHER_ROLE_GRANTED_AUDIT_EVENT_TYPE,
  WORKSHOP_PUBLISHER_STATUS_AUDIT_EVENT_TYPE,
  WorkshopIdentityError,
  WorkshopPublisherAdministrationError,
  workshopPublisherAdministrationAuditCodec,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it } from 'vitest';
import {
  withReplicaFixtureWrites,
  createWorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';

import { createDrizzlePublisherAdministrationPersistence } from './drizzle-persistence';
import { createDrizzleAdminBootstrapPersistence } from '../drizzle-rbac-persistence';
import { createWorkshopPublisherAdministrationService } from './service';
import { createWorkshopAdminBootstrapService } from '../rbac-service';

const adminProfileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const targetProfileId = '01890d57-02d8-7cc1-98a1-123456789abd';
const secondAdminProfileId = '01890d57-02d8-7cc1-98a1-123456789abe';
const bootstrapGrantId = '01890d57-02d8-7cc1-98a1-123456789abf';
const adminPublisherId = `pub_v1_${'a'.repeat(32)}`;
const targetPublisherId = `pub_v1_${'b'.repeat(32)}`;
const secondAdminPublisherId = `pub_v1_${'c'.repeat(32)}`;
const firstMutationId = '0198a111-2222-7333-8444-555555555551';
const secondMutationId = '0198a111-2222-7333-8444-555555555552';
const thirdMutationId = '0198a111-2222-7333-8444-555555555553';
const fourthMutationId = '0198a111-2222-7333-8444-555555555554';
const releaseHistoryPackageRecordId = '0198a111-2222-7333-8444-555555555560';

const adminActor: WorkshopActor = {
  profileId: adminProfileId,
  publisherId: adminPublisherId,
  status: 'active',
  roles: ['admin'],
};

type Harness = Readonly<{
  database: PGlite;
  execute: WorkshopPGliteTestDatabase['execute'];
  service: ReturnType<typeof createWorkshopPublisherAdministrationService>;
}>;

const openDatabases: WorkshopPGliteTestDatabase[] = [];

async function seedProfile(
  database: PGlite,
  profileId: string,
  publisherId: string,
  subjectKey: string,
  username: string,
) {
  await database.query(`
    insert into workshop_publisher_profiles (
      profile_id, discord_subject_key, publisher_id,
      last_known_username, last_known_display_name
    ) values ($1, $2, $3, $4, $4)
  `, [profileId, `dsk_v1_${subjectKey.repeat(64)}`, publisherId, username]);
  await database.query(
    'insert into workshop_profile_usage (profile_id) values ($1)',
    [profileId],
  );
}

async function createHarness(
  options: Readonly<{ withAdmin?: boolean }> = {},
): Promise<Harness> {
  const testDatabase = await createWorkshopPGliteTestDatabase();
  openDatabases.push(testDatabase);
  await seedProfile(
    testDatabase.database,
    adminProfileId,
    adminPublisherId,
    'a',
    'admin-user',
  );
  await seedProfile(
    testDatabase.database,
    targetProfileId,
    targetPublisherId,
    'b',
    'target-user',
  );
  await seedProfile(
    testDatabase.database,
    secondAdminProfileId,
    secondAdminPublisherId,
    'c',
    'second-admin',
  );
  if (options.withAdmin ?? true) {
    await testDatabase.database.query(`
      insert into workshop_role_grants (
        role_grant_id, profile_id, role, grant_source
      ) values ($1, $2, 'admin', 'bootstrap')
    `, [bootstrapGrantId, adminProfileId]);
  }
  return {
    database: testDatabase.database,
    execute: testDatabase.execute,
    service: createWorkshopPublisherAdministrationService(
      createDrizzlePublisherAdministrationPersistence(),
    ),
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

function releaseHistoryId(value: number): string {
  return `0198a111-2222-7333-8444-${value.toString(16).padStart(12, '0')}`;
}

async function seedReleaseHistoryPackage(database: PGlite): Promise<void> {
  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id,
        created_by_profile_id, first_published_at,
        availability_revision, availability_updated_at, created_at, updated_at
      ) values (
        $1, 'mod', 'release_history', $2, $3, $2,
        '2026-07-18T00:00:00.000Z', 2, '2026-07-19T01:00:00.000Z',
        '2026-07-18T00:00:00.000Z', '2026-07-19T02:00:00.000Z'
      )
    `, [releaseHistoryPackageRecordId, targetProfileId, targetPublisherId]);
  });
}

async function seedReleaseHistoryRelease(
  database: PGlite,
  input: Readonly<{
    idBase: number;
    version: string;
    publishedAt: string;
  }>,
): Promise<void> {
  const hash = input.idBase.toString(16).padStart(64, '0');
  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      insert into workshop_package_releases (
        release_id, release_publication_id, build_id, package_record_id,
        content_hash, version, display_name, summary, tags, environment,
        manifest_envelope, manifest_hash, manifest_byte_length,
        signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
        published_at
      ) values (
        $1, $2, $3, $4, $5, $6, 'Release history',
        'Release history package', array[]::text[], 'preview',
        '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb,
        $5, 1, 'Ed25519', 'preview-key', 'preview', $7, $8
      )
    `, [
      releaseHistoryId(input.idBase),
      releaseHistoryId(input.idBase + 1),
      releaseHistoryId(input.idBase + 2),
      releaseHistoryPackageRecordId,
      hash,
      input.version,
      releaseHistoryId(input.idBase + 8),
      input.publishedAt,
    ]);
  });
}

afterEach(async () => {
  await Promise.all(openDatabases.splice(0).map((database) => database.close()));
});

describe('Drizzle Workshop publisher administration', () => {
  it('grants a role with CAS, immutable before/after audit, and exact idempotency', async () => {
    const { database, execute, service } = await createHarness();
    const command = {
      schemaVersion: 1 as const,
      data: {
        mutationId: firstMutationId,
        publisherId: targetPublisherId,
        expectedSecurityRevision: 0,
        action: 'grant' as const,
        role: 'moderator' as const,
        expectedAssigned: false as const,
        reason: 'Add review coverage',
      },
    };
    const first = await execute((db) => db.transaction(
      (transaction) => service.grantRole(adminActor, transaction, command),
    ));
    const replay = await execute((db) => db.transaction(
      (transaction) => service.grantRole(adminActor, transaction, command),
    ));
    expect(replay).toEqual(first);
    expect(first).toMatchObject({
      mutationId: firstMutationId,
      publisherId: targetPublisherId,
      securityRevision: 1,
      roles: ['moderator'],
    });
    expect(await countRows(database, 'workshop_security_audit_events')).toBe(1);

    const audit = await database.query<{
      actor_profile_id: string;
      subject_profile_id: string;
      details_envelope: unknown;
    }>(`
      select actor_profile_id, subject_profile_id, details_envelope
      from workshop_security_audit_events where event_id = $1
    `, [firstMutationId], { rowMode: 'object' });
    expect(audit.rows[0]).toMatchObject({
      actor_profile_id: adminProfileId,
      subject_profile_id: targetProfileId,
    });
    expect(workshopPublisherAdministrationAuditCodec.decode(
      audit.rows[0]!.details_envelope,
    ).data).toMatchObject({
      action: 'role_granted',
      reason: 'Add review coverage',
      before: { securityRevision: 0, roles: [] },
      after: { securityRevision: 1, roles: ['moderator'] },
    });

    await expect(execute((db) => db.transaction(
      (transaction) => service.grantRole(adminActor, transaction, {
        ...command,
        data: { ...command.data, reason: 'Reuse another command' },
      }),
    ))).rejects.toMatchObject({
      code: 'MUTATION_ID_CONFLICT',
    } satisfies Partial<WorkshopPublisherAdministrationError>);
    await expect(execute((db) => db.transaction(
      (transaction) => service.grantRole(adminActor, transaction, {
        ...command,
        data: { ...command.data, mutationId: secondMutationId },
      }),
    ))).rejects.toMatchObject({
      code: 'ADMIN_STATE_CONFLICT',
    } satisfies Partial<WorkshopPublisherAdministrationError>);
  });

  it('records punishment reasons without deleting roles and denies a banned admin immediately', async () => {
    const { execute, service } = await createHarness();
    await execute((db) => db.transaction(
      (transaction) => service.grantRole(adminActor, transaction, {
        schemaVersion: 1,
        data: {
          mutationId: firstMutationId,
          publisherId: targetPublisherId,
          expectedSecurityRevision: 0,
          action: 'grant',
          role: 'moderator',
          expectedAssigned: false,
          reason: 'Prepare moderation duties',
        },
      }),
    ));
    const statusCommand = {
      schemaVersion: 1 as const,
      data: {
        mutationId: secondMutationId,
        publisherId: targetPublisherId,
        expectedSecurityRevision: 1,
        expectedStatus: 'active' as const,
        status: 'banned' as const,
        reason: 'Repeated unsafe publication attempts',
      },
    };
    const firstStatusResult = await execute((db) => db.transaction(
      (transaction) => service.setStatus(adminActor, transaction, statusCommand),
    ));
    const replayedStatusResult = await execute((db) => db.transaction(
      (transaction) => service.setStatus(adminActor, transaction, statusCommand),
    ));
    expect(replayedStatusResult).toEqual(firstStatusResult);

    const detail = await execute((db) => db.transaction(
      (transaction) => service.getPublisher(adminActor, transaction, targetPublisherId),
    ));
    expect(detail).toMatchObject({
      securityRevision: 2,
      status: 'banned',
      roles: ['moderator'],
      viewerIsTarget: false,
    });
    expect(JSON.stringify(detail)).not.toContain('discordSubjectKey');
    expect(JSON.stringify(detail)).not.toContain(targetProfileId);

    const selfDetail = await execute((db) => db.transaction(
      (transaction) => service.getPublisher(adminActor, transaction, adminPublisherId),
    ));
    expect(selfDetail).toMatchObject({
      publisherId: adminPublisherId,
      viewerIsTarget: true,
    });

    const punishments = await execute((db) => db.transaction(
      (transaction) => service.listPunishments(
        adminActor,
        transaction,
        targetPublisherId,
        {},
      ),
    ));
    expect(punishments.items).toEqual([expect.objectContaining({
      actor: {
        publisherId: adminPublisherId,
        displayName: 'admin-user',
        username: 'admin-user',
      },
      previousStatus: 'active',
      nextStatus: 'banned',
      reason: 'Repeated unsafe publication attempts',
    })]);

    const staleAdminActor: WorkshopActor = { ...adminActor, status: 'active' };
    await expect(execute((db) => db.transaction(
      (transaction) => service.setStatus(adminActor, transaction, {
        schemaVersion: 1,
        data: {
          mutationId: thirdMutationId,
          publisherId: adminPublisherId,
          expectedSecurityRevision: 0,
          expectedStatus: 'active',
          status: 'banned',
          reason: 'Administrative suspension',
        },
      }),
    ))).rejects.toMatchObject({
      code: 'LAST_ACTIVE_ADMIN',
    } satisfies Partial<WorkshopPublisherAdministrationError>);
    // Grant a second admin before proving that a committed ban removes
    // authority immediately.
    await execute((db) => db.transaction(
      (transaction) => service.grantRole(adminActor, transaction, {
        schemaVersion: 1,
        data: {
          mutationId: thirdMutationId,
          publisherId: secondAdminPublisherId,
          expectedSecurityRevision: 0,
          action: 'grant',
          role: 'admin',
          expectedAssigned: false,
          reason: 'Maintain active administration coverage',
        },
      }),
    ));
    const selfBanCommand = {
      schemaVersion: 1 as const,
      data: {
        mutationId: fourthMutationId,
        publisherId: adminPublisherId,
        expectedSecurityRevision: 0,
        expectedStatus: 'active' as const,
        status: 'banned' as const,
        reason: 'Administrative suspension',
      },
    };
    const selfBanResult = await execute((db) => db.transaction(
      (transaction) => service.setStatus(adminActor, transaction, selfBanCommand),
    ));
    const bannedAdminActor: WorkshopActor = { ...adminActor, status: 'banned' };
    await expect(execute((db) => db.transaction(
      (transaction) => service.setStatus(bannedAdminActor, transaction, selfBanCommand),
    ))).resolves.toEqual(selfBanResult);
    await expect(execute((db) => db.transaction(
      (transaction) => service.setStatus(bannedAdminActor, transaction, {
        ...selfBanCommand,
        data: {
          ...selfBanCommand.data,
          mutationId: '0198a111-2222-7333-8444-555555555555',
        },
      }),
    ))).rejects.toMatchObject({
      code: 'PROFILE_BANNED',
    } satisfies Partial<WorkshopIdentityError>);
    await expect(execute((db) => db.transaction(
      (transaction) => service.listPublishers(staleAdminActor, transaction, {}),
    ))).rejects.toMatchObject({
      code: 'PROFILE_BANNED',
    } satisfies Partial<WorkshopIdentityError>);
  });

  it('preserves the last active admin across role revocation and status changes', async () => {
    const { execute, service } = await createHarness();
    await expect(execute((db) => db.transaction(
      (transaction) => service.revokeRole(adminActor, transaction, {
        schemaVersion: 1,
        data: {
          mutationId: firstMutationId,
          publisherId: adminPublisherId,
          expectedSecurityRevision: 0,
          action: 'revoke',
          role: 'admin',
          expectedAssigned: true,
          reason: 'Attempt to remove final administrator',
        },
      }),
    ))).rejects.toMatchObject({
      code: 'LAST_ACTIVE_ADMIN',
    } satisfies Partial<WorkshopPublisherAdministrationError>);
    await expect(execute((db) => db.transaction(
      (transaction) => service.setStatus(adminActor, transaction, {
        schemaVersion: 1,
        data: {
          mutationId: secondMutationId,
          publisherId: adminPublisherId,
          expectedSecurityRevision: 0,
          expectedStatus: 'active',
          status: 'banned',
          reason: 'Attempt to ban final administrator',
        },
      }),
    ))).rejects.toMatchObject({
      code: 'LAST_ACTIVE_ADMIN',
    } satisfies Partial<WorkshopPublisherAdministrationError>);
  });

  it('rejects stale role intent after an assignment ABA cycle', async () => {
    const { execute, service } = await createHarness();
    await execute((db) => db.transaction(
      (transaction) => service.grantRole(adminActor, transaction, {
        schemaVersion: 1,
        data: {
          mutationId: firstMutationId,
          publisherId: targetPublisherId,
          expectedSecurityRevision: 0,
          action: 'grant',
          role: 'moderator',
          expectedAssigned: false,
          reason: 'Initial moderation coverage',
        },
      }),
    ));
    await execute((db) => db.transaction(
      (transaction) => service.revokeRole(adminActor, transaction, {
        schemaVersion: 1,
        data: {
          mutationId: secondMutationId,
          publisherId: targetPublisherId,
          expectedSecurityRevision: 1,
          action: 'revoke',
          role: 'moderator',
          expectedAssigned: true,
          reason: 'End initial moderation coverage',
        },
      }),
    ));

    await expect(execute((db) => db.transaction(
      (transaction) => service.grantRole(adminActor, transaction, {
        schemaVersion: 1,
        data: {
          mutationId: thirdMutationId,
          publisherId: targetPublisherId,
          expectedSecurityRevision: 0,
          action: 'grant',
          role: 'moderator',
          expectedAssigned: false,
          reason: 'Stale replay after assignment returned to false',
        },
      }),
    ))).rejects.toMatchObject({
      code: 'ADMIN_STATE_CONFLICT',
    } satisfies Partial<WorkshopPublisherAdministrationError>);
  });

  it('replays an exact self-revocation after the actor loses admin authority', async () => {
    const { execute, service } = await createHarness();
    await execute((db) => db.transaction(
      (transaction) => service.grantRole(adminActor, transaction, {
        schemaVersion: 1,
        data: {
          mutationId: firstMutationId,
          publisherId: secondAdminPublisherId,
          expectedSecurityRevision: 0,
          action: 'grant',
          role: 'admin',
          expectedAssigned: false,
          reason: 'Maintain active administration coverage',
        },
      }),
    ));
    const command = {
      schemaVersion: 1 as const,
      data: {
        mutationId: secondMutationId,
        publisherId: adminPublisherId,
        expectedSecurityRevision: 0,
        action: 'revoke' as const,
        role: 'admin' as const,
        expectedAssigned: true as const,
        reason: 'Transfer administration authority',
      },
    };
    const [first, concurrentReplay] = await Promise.all([
      execute((db) => db.transaction(
        (transaction) => service.revokeRole(adminActor, transaction, command),
      )),
      execute((db) => db.transaction(
        (transaction) => service.revokeRole(adminActor, transaction, command),
      )),
    ]);
    expect(concurrentReplay).toEqual(first);
    const demotedAdminActor: WorkshopActor = { ...adminActor, roles: [] };
    await expect(execute((db) => db.transaction(
      (transaction) => service.revokeRole(demotedAdminActor, transaction, command),
    ))).resolves.toEqual(first);
    await expect(execute((db) => db.transaction(
      (transaction) => service.revokeRole(demotedAdminActor, transaction, {
        ...command,
        data: { ...command.data, mutationId: thirdMutationId },
      }),
    ))).rejects.toMatchObject({
      code: 'FORBIDDEN',
    } satisfies Partial<WorkshopIdentityError>);
  });

  it('paginates audit rows without losing PostgreSQL sub-millisecond timestamps', async () => {
    const { database, execute, service } = await createHarness();
    const details = (mutationId: string) => workshopPublisherAdministrationAuditCodec.encode({
      action: 'status_changed',
      mutationId,
      publisherId: targetPublisherId,
      reason: 'Pagination fixture',
      before: { securityRevision: 0, status: 'active', roles: [] },
      after: { securityRevision: 1, status: 'banned', roles: [] },
    });
    await database.query(`
      insert into workshop_security_audit_events (
        event_id, event_type, actor_profile_id, subject_profile_id,
        details_envelope, occurred_at
      ) values
        ($1, $5, $3, $4, $6::jsonb,
          '2026-07-19T04:00:00.000123Z'),
        ($2, $5, $3, $4, $7::jsonb,
          '2026-07-19T04:00:00.000456Z')
    `, [
      thirdMutationId,
      fourthMutationId,
      adminProfileId,
      targetProfileId,
      WORKSHOP_PUBLISHER_STATUS_AUDIT_EVENT_TYPE,
      JSON.stringify(details(thirdMutationId)),
      JSON.stringify(details(fourthMutationId)),
    ]);

    const firstPage = await execute((db) => db.transaction(
      (transaction) => service.listPunishments(
        adminActor,
        transaction,
        targetPublisherId,
        { limit: 1 },
      ),
    ));
    expect(firstPage.items).toHaveLength(1);
    expect(firstPage.nextCursor).not.toBeNull();
    const secondPage = await execute((db) => db.transaction(
      (transaction) => service.listPunishments(
        adminActor,
        transaction,
        targetPublisherId,
        { limit: 1, cursor: firstPage.nextCursor },
      ),
    ));
    expect(new Set([
      firstPage.items[0]!.eventId,
      secondPage.items[0]!.eventId,
    ])).toEqual(new Set([thirdMutationId, fourthMutationId]));
  });

  it('fails role history closed when event type and audit action disagree', async () => {
    const { database, execute, service } = await createHarness();
    const mismatched = workshopPublisherAdministrationAuditCodec.encode({
      action: 'role_revoked',
      mutationId: firstMutationId,
      publisherId: targetPublisherId,
      role: 'moderator',
      roleGrantId: bootstrapGrantId,
      reason: 'Mismatched audit fixture',
      before: { securityRevision: 0, status: 'active', roles: ['moderator'] },
      after: { securityRevision: 1, status: 'active', roles: [] },
    });
    await database.query(`
      insert into workshop_security_audit_events (
        event_id, event_type, actor_profile_id, subject_profile_id,
        details_envelope, occurred_at
      ) values ($1, $2, $3, $4, $5::jsonb, now())
    `, [
      firstMutationId,
      WORKSHOP_PUBLISHER_ROLE_GRANTED_AUDIT_EVENT_TYPE,
      adminProfileId,
      targetProfileId,
      JSON.stringify(mismatched),
    ]);

    await expect(execute((db) => db.transaction(
      (transaction) => service.listRoleHistory(
        adminActor,
        transaction,
        targetPublisherId,
        {},
      ),
    ))).rejects.toMatchObject({
      code: 'ADMIN_DATA_INTEGRITY_FAILED',
    } satisfies Partial<WorkshopPublisherAdministrationError>);
  });

  it('reads back the active bootstrap admin audit through role history', async () => {
    const { execute, service } = await createHarness({ withAdmin: false });
    const bootstrap = createWorkshopAdminBootstrapService(
      createDrizzleAdminBootstrapPersistence(execute),
    );
    await bootstrap.bootstrapAdmin({ targetPublisherId: adminPublisherId });

    await expect(execute((db) => db.transaction(
      (transaction) => service.listRoleHistory(
        adminActor,
        transaction,
        adminPublisherId,
        {},
      ),
    ))).resolves.toMatchObject({
      publisherId: adminPublisherId,
      currentRoles: ['admin'],
      items: [expect.objectContaining({
        actor: null,
        action: 'bootstrap',
        role: 'admin',
      })],
    });
  });

  it('returns safe publisher list and role history DTOs without private identity keys', async () => {
    const { execute, service } = await createHarness();
    await execute((db) => db.transaction(
      (transaction) => service.grantRole(adminActor, transaction, {
        schemaVersion: 1,
        data: {
          mutationId: firstMutationId,
          publisherId: targetPublisherId,
          expectedSecurityRevision: 0,
          action: 'grant',
          role: 'moderator',
          expectedAssigned: false,
          reason: 'Add review coverage',
        },
      }),
    ));
    const list = await execute((db) => db.transaction(
      (transaction) => service.listPublishers(adminActor, transaction, {
        role: 'moderator',
        limit: 10,
      }),
    ));
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({
      publisherId: targetPublisherId,
      securityRevision: 1,
      username: 'target-user',
      roles: ['moderator'],
      releaseCount: 0,
    });
    const roleHistory = await execute((db) => db.transaction(
      (transaction) => service.listRoleHistory(
        adminActor,
        transaction,
        targetPublisherId,
        {},
      ),
    ));
    expect(roleHistory).toMatchObject({
      publisherId: targetPublisherId,
      securityRevision: 1,
      currentRoles: ['moderator'],
      items: [expect.objectContaining({
        actor: {
          publisherId: adminPublisherId,
          displayName: 'admin-user',
          username: 'admin-user',
        },
        action: 'granted',
        reason: 'Add review coverage',
        beforeRoles: [],
        afterRoles: ['moderator'],
      })],
    });
    const wire = JSON.stringify({ list, roleHistory });
    expect(wire).not.toContain('dsk_v1_');
    expect(wire).not.toContain(targetProfileId);
  });

  it('searches publishers by name, username or publisher ID', async () => {
    const { database, execute, service } = await createHarness();
    await withReplicaFixtureWrites(database, () => database.query(`
      update workshop_publisher_profiles
      set last_known_display_name = 'Snow Studio', public_display_name = 'Snow Studio'
      where profile_id = $1
    `, [targetProfileId]));
    const search = async (text: string) => (await execute((db) => db.transaction(
      (transaction) => service.listPublishers(adminActor, transaction, { search: text }),
    ))).items.map((publisher) => publisher.publisherId);
    expect(await search('snow studio')).toEqual([targetPublisherId]);
    expect(await search('TARGET-')).toEqual([targetPublisherId]);
    expect(await search('bbbb')).toEqual([targetPublisherId]);
    expect(await search('admin')).toEqual([adminPublisherId, secondAdminPublisherId]);
    expect(await search('_user')).toEqual([]);
  });

  it('lists each published work once, named and counted by its latest release', async () => {
    const { database, execute, service } = await createHarness();
    await seedReleaseHistoryPackage(database);
    await seedReleaseHistoryRelease(database, {
      idBase: 0x100,
      version: '1.0.0',
      publishedAt: '2026-07-19T02:00:00.000Z',
    });
    await seedReleaseHistoryRelease(database, {
      idBase: 0x200,
      version: '2.0.0',
      publishedAt: '2026-07-19T03:00:00.000Z',
    });

    const works = await execute((db) => db.transaction(
      (transaction) => service.listWorks(adminActor, transaction, targetPublisherId, {}),
    ));
    expect(works).toEqual({
      publisherId: targetPublisherId,
      items: [{
        packageRecordId: releaseHistoryPackageRecordId,
        packageId: `mod:${targetPublisherId}.release_history`,
        packageType: 'mod',
        title: 'Release history',
        latestVersion: '2.0.0',
        releaseCount: 2,
        lastPublishedAt: '2026-07-19T03:00:00.000Z',
        availability: 'available',
        availabilityRevision: 2,
        availabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
      }],
      nextCursor: null,
    });
    await expect(execute((db) => db.transaction(
      (transaction) => service.listWorks(adminActor, transaction, adminPublisherId, {}),
    ))).resolves.toMatchObject({ items: [], nextCursor: null });
  });

  it('pages works by their latest publication with a stable cursor', async () => {
    const { database, execute, service } = await createHarness();
    await seedReleaseHistoryPackage(database);
    await seedReleaseHistoryRelease(database, {
      idBase: 0x100,
      version: '1.0.0',
      publishedAt: '2026-07-19T02:00:00.000Z',
    });
    const secondRecordId = '0198a111-2222-7333-8444-555555555561';
    await withReplicaFixtureWrites(database, async () => {
      await database.query(`
        insert into workshop_packages (
          package_record_id, type, slug, owner_profile_id, publisher_id,
          created_by_profile_id, first_published_at,
          availability_revision, availability_updated_at, created_at, updated_at
        ) values (
          $1, 'mod', 'second_work', $2, $3, $2,
          '2026-07-18T00:00:00.000Z', 0, '2026-07-18T00:00:00.000Z',
          '2026-07-18T00:00:00.000Z', '2026-07-18T00:00:00.000Z'
        )
      `, [secondRecordId, targetProfileId, targetPublisherId]);
      await database.query(`
        insert into workshop_package_releases (
          release_id, release_publication_id, build_id, package_record_id,
          content_hash, version, display_name, summary, tags, environment,
          manifest_envelope, manifest_hash, manifest_byte_length,
          signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
          published_at
        ) values (
          $1, $2, $3, $4, $5, '0.1.0', '第二部作品',
          'Second work', array[]::text[], 'preview',
          '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb,
          $5, 1, 'Ed25519', 'preview-key', 'preview', $6, '2026-07-19T05:00:00.000Z'
        )
      `, [
        releaseHistoryId(0x300),
        releaseHistoryId(0x301),
        releaseHistoryId(0x302),
        secondRecordId,
        (0x300).toString(16).padStart(64, '0'),
        releaseHistoryId(0x308),
      ]);
    });

    const first = await execute((db) => db.transaction(
      (transaction) => service.listWorks(adminActor, transaction, targetPublisherId, { limit: 1 }),
    ));
    expect(first.items.map((work) => work.title)).toEqual(['第二部作品']);
    expect(first.nextCursor).toEqual({
      lastPublishedAt: '2026-07-19T05:00:00.000Z',
      packageId: `mod:${targetPublisherId}.second_work`,
    });
    const second = await execute((db) => db.transaction(
      (transaction) => service.listWorks(adminActor, transaction, targetPublisherId, {
        cursor: first.nextCursor,
        limit: 1,
      }),
    ));
    expect(second.items.map((work) => work.title)).toEqual(['Release history']);
    expect(second.nextCursor).toBeNull();
  });
});
