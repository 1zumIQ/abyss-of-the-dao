import {
  WORKSHOP_PUBLISHER_ROLE_GRANTED_AUDIT_EVENT_TYPE,
  WorkshopIdentityError,
  WorkshopPublisherAdministrationError,
  workshopPublisherAdministrationAuditCodec,
  workshopSecurityAuditCodec,
  type WorkshopActor,
} from '@/modules/identity/domain';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

import { createDrizzleWorkshopPublisherAdministrationPersistence } from './drizzle-publisher-administration';
import { createWorkshopPublisherAdministrationService } from './publisher-administration-service';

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
const releaseHistoryPackageId = `mod:${targetPublisherId}.release_history`;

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

async function createHarness(): Promise<Harness> {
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
  await testDatabase.database.query(`
    insert into workshop_role_grants (
      role_grant_id, profile_id, role, grant_source
    ) values ($1, $2, 'admin', 'bootstrap')
  `, [bootstrapGrantId, adminProfileId]);
  return {
    database: testDatabase.database,
    execute: testDatabase.execute,
    service: createWorkshopPublisherAdministrationService(
      createDrizzleWorkshopPublisherAdministrationPersistence(),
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
  await database.exec('set session_replication_role = replica');
  try {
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
  } finally {
    await database.exec('set session_replication_role = origin');
  }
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
  await database.exec('set session_replication_role = replica');
  try {
    await database.query(`
      insert into workshop_package_releases (
        release_id, release_publication_id, build_id, approval_decision_id,
        submission_id, package_record_id, work_item_id, snapshot_id,
        snapshot_hash, validation_run_id, ruleset_version, ruleset_manifest_hash,
        report_hash, content_hash, package_id, version, display_name, summary,
        environment, build_plan_envelope, build_plan_hash, build_envelope,
        build_hash, build_profile_hash, authoring_snapshot_hash, manifest_envelope,
        manifest_hash, manifest_byte_length, signature_algorithm, signing_key_id,
        trust_domain, artifact_object_id, artifact_store_identity,
        artifact_pathname, artifact_url, artifact_download_url, artifact_etag,
        artifact_sha256, artifact_byte_length, artifact_content_type, published_at
      ) values (
        $1, $2, $3, $4, $5, $6, $7, $8,
        $9, $10, 'rules-v1', $9, $9, $9, $11, $12, 'Release history',
        'Release history package', 'preview',
        '{"schemaVersion":2,"data":{"configuration":"configured"}}'::jsonb,
        $9, '{"schemaVersion":1,"data":{}}'::jsonb, $9, $9, $9,
        '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb,
        $9, 1, 'Ed25519', 'preview-key', 'preview', $13,
        'workshop-preview-blob-public', $14, $15, $16, $17, $9, 1,
        'application/vnd.daoyuan.dymod+zip', $18
      )
    `, [
      releaseHistoryId(input.idBase),
      releaseHistoryId(input.idBase + 1),
      releaseHistoryId(input.idBase + 2),
      releaseHistoryId(input.idBase + 3),
      releaseHistoryId(input.idBase + 4),
      releaseHistoryPackageRecordId,
      releaseHistoryId(input.idBase + 5),
      releaseHistoryId(input.idBase + 6),
      hash,
      releaseHistoryId(input.idBase + 7),
      releaseHistoryPackageId,
      input.version,
      releaseHistoryId(input.idBase + 8),
      `packages/${releaseHistoryPackageRecordId}/releases/${input.version}/artifact.dymod`,
      `https://public.example/packages/${releaseHistoryPackageRecordId}/${input.version}`,
      `https://public.example/packages/${releaseHistoryPackageRecordId}/${input.version}?download=1`,
      `etag-${input.version}`,
      input.publishedAt,
    ]);
  } finally {
    await database.exec('set session_replication_role = origin');
  }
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
      actorPublisherId: adminPublisherId,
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
    const details = workshopSecurityAuditCodec.encode({
      action: 'profile_status_changed',
      previousStatus: 'active',
      nextStatus: 'banned',
      subjectProfileId: targetProfileId,
    });
    await database.query(`
      insert into workshop_security_audit_events (
        event_id, event_type, actor_profile_id, subject_profile_id,
        details_envelope, occurred_at
      ) values
        ($1, 'workshop.profile_status_changed', $3, $4, $5::jsonb,
          '2026-07-19T04:00:00.000123Z'),
        ($2, 'workshop.profile_status_changed', $3, $4, $5::jsonb,
          '2026-07-19T04:00:00.000456Z')
    `, [
      thirdMutationId,
      fourthMutationId,
      adminProfileId,
      targetProfileId,
      JSON.stringify(details),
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

  it('projects one package availability token across its release history', async () => {
    const { database, execute, service } = await createHarness();
    await seedReleaseHistoryPackage(database);
    await seedReleaseHistoryRelease(database, {
      idBase: 0x100,
      version: '1.0.0',
      publishedAt: '2026-07-19T02:00:00.000Z',
    });

    const beforeNextRelease = await execute((db) => db.transaction(
      (transaction) => service.listReleases(
        adminActor,
        transaction,
        targetPublisherId,
        {},
      ),
    ));
    expect(beforeNextRelease.items).toEqual([expect.objectContaining({
      version: '1.0.0',
      availability: 'available',
      availabilityRevision: 2,
      availabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
      deletedAt: null,
      updatedAt: '2026-07-19T02:00:00.000Z',
    })]);

    await seedReleaseHistoryRelease(database, {
      idBase: 0x200,
      version: '2.0.0',
      publishedAt: '2026-07-19T03:00:00.000Z',
    });
    await database.query(`
      update workshop_packages
      set updated_at = '2026-07-19T03:00:00.000Z'
      where package_record_id = $1
    `, [releaseHistoryPackageRecordId]);

    const afterNextRelease = await execute((db) => db.transaction(
      (transaction) => service.listReleases(
        adminActor,
        transaction,
        targetPublisherId,
        {},
      ),
    ));
    expect(afterNextRelease.items).toHaveLength(2);
    expect(afterNextRelease.items.map((item) => ({
      availability: item.availability,
      availabilityRevision: item.availabilityRevision,
      availabilityUpdatedAt: item.availabilityUpdatedAt,
      deletedAt: item.deletedAt,
      updatedAt: item.updatedAt,
    }))).toEqual([
      {
        availability: 'available',
        availabilityRevision: 2,
        availabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
        deletedAt: null,
        updatedAt: '2026-07-19T03:00:00.000Z',
      },
      {
        availability: 'available',
        availabilityRevision: 2,
        availabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
        deletedAt: null,
        updatedAt: '2026-07-19T03:00:00.000Z',
      },
    ]);
  });
});
