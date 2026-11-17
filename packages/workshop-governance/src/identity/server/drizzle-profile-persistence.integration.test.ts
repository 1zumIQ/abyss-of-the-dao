import type { WorkshopDatabase, WorkshopDatabaseExecutor, WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import * as workshopSchema from '@daoyuan/database/workshop/schema';
import { readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';
import {
  workshopPackages,
  workshopProfileUsage,
  workshopPublisherProfiles,
  workshopRoleGrants,
} from '@daoyuan/database/workshop/schema';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { createWorkshopPGliteTestDatabase } from '@daoyuan/database/testing/workshop/pglite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';

import {
  readWorkshopIdentityKeyConfig,
  WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES,
} from './config';
import { lockWorkshopActorWithProfile } from './actor-profile-lock';
import { createDrizzleProfilePersistence } from './drizzle-profile-persistence';
import { createDrizzleReadOnlyProfilePersistence } from './drizzle-read-only-profile-persistence';
import {
  deriveDiscordSubjectKeyCandidates,
  derivePublisherId,
} from './identifiers';
import {
  commitWorkshopProfileMutation,
  rollbackWorkshopProfileMutation,
  type WorkshopMutationDecision,
} from './profile-persistence';
import { createWorkshopIdentityService } from './profile-service';
import { createWorkshopReadOnlyIdentityService } from './read-only-identity';

const observedAt = new Date('2026-07-18T08:00:00.000Z');
const sessionObservedAt = new Date('2026-07-18T07:00:00.000Z');
const updatedSessionObservedAt = new Date('2026-07-18T07:30:00.000Z');
const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const secondProfileId = '01890d57-02d8-7cc1-98a1-123456789abd';
const thirdProfileId = '01890d57-02d8-7cc1-98a1-123456789abe';
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789abf';
const secondPackageRecordId = '01890d57-02d8-7cc1-98a1-123456789ac0';
const roleGrantId = '01890d57-02d8-7cc1-98a1-123456789ac1';
const revokedRoleGrantId = '01890d57-02d8-7cc1-98a1-123456789ac2';
const session = {
  principal: { provider: 'discord' as const, subject: '123456789012345678' },
  identitySnapshot: {
    username: 'snow',
    displayName: 'Snow',
    avatarHash: 'a_abcdef123456',
  },
  issuedAt: Math.floor(sessionObservedAt.getTime() / 1_000),
};
const updatedSession = {
  ...session,
  identitySnapshot: {
    username: 'snow_new',
    displayName: 'Snow New',
    avatarHash: null,
  },
  issuedAt: Math.floor(updatedSessionObservedAt.getTime() / 1_000),
};

const config = readWorkshopIdentityKeyConfig({
  [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring]: JSON.stringify({
    schemaVersion: 1,
    data: {
      active: { keyVersion: 2, key: Buffer.alloc(32, 1).toString('base64') },
      retained: [{ keyVersion: 1, key: Buffer.alloc(32, 2).toString('base64') }],
    },
  }),
  [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey]: JSON.stringify({
    schemaVersion: 1,
    data: { keyVersion: 3, key: Buffer.alloc(32, 3).toString('base64') },
  }),
});

let testDatabase: WorkshopPGliteTestDatabase;
let execute: WorkshopDatabaseExecutor;

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  execute = testDatabase.execute;
});

afterEach(async () => {
  await testDatabase.close();
});

async function tableCount(table: string): Promise<number> {
  const result = await testDatabase.database.query<{ count: number }>(
    `select count(*)::int as count from ${table}`,
  );
  return Number(result.rows[0]?.count ?? 0);
}

async function readPublicProjection(targetProfileId = profileId): Promise<{
  publicDisplayName: string;
  publicProjectionRevision: number;
  publicProjectionChangedAt: string;
}> {
  const result = await testDatabase.database.query<{
    public_display_name: string;
    public_projection_revision: number;
    public_projection_changed_at: Date;
  }>(`
    select public_display_name, public_projection_revision::int,
      public_projection_changed_at
    from workshop_publisher_profiles
    where profile_id = $1
  `, [targetProfileId]);
  const projection = result.rows[0]!;
  return {
    publicDisplayName: projection.public_display_name,
    publicProjectionRevision: projection.public_projection_revision,
    publicProjectionChangedAt: new Date(projection.public_projection_changed_at).toISOString(),
  };
}

function identityService(
  generatedIds: readonly string[] = [profileId],
  databaseExecutor: WorkshopDatabaseExecutor = execute,
  now: () => Date = () => observedAt,
) {
  const iterator = generatedIds[Symbol.iterator]();
  return createWorkshopIdentityService(
    createDrizzleProfilePersistence(databaseExecutor),
    () => iterator.next().value ?? profileId,
    now,
  );
}

function createQueryLoggingExecutor(queries: string[]): WorkshopDatabaseExecutor {
  const database = drizzle(testDatabase.database, {
    schema: workshopSchema,
    logger: {
      logQuery(query) {
        queries.push(query);
      },
    },
  });
  return (operation) => operation(database as unknown as WorkshopDatabase);
}

describe('Drizzle Workshop profile persistence', () => {
  it('does not create profile or usage rows for a lookup-only miss', async () => {
    await expect(identityService().readActor(session, config)).resolves.toBeNull();
    await expect(tableCount('workshop_publisher_profiles')).resolves.toBe(0);
    await expect(tableCount('workshop_profile_usage')).resolves.toBe(0);
  });

  it('does not create identity rows for a missing transaction-scoped actor', async () => {
    let callbackCalled = false;
    await expect(identityService().withExistingActor(
      session,
      config,
      async () => {
        callbackCalled = true;
        return 'must-not-run';
      },
    )).resolves.toBeNull();
    expect(callbackCalled).toBe(false);
    await expect(tableCount('workshop_publisher_profiles')).resolves.toBe(0);
    await expect(tableCount('workshop_profile_usage')).resolves.toBe(0);
  });

  it('finds a bound Discord account without a matching HMAC and preserves its permanent identity', async () => {
    const permanentPublisherId = `pub_v1_${'a'.repeat(32)}`;
    const unmatchedKey = `dsk_v9_${'f'.repeat(64)}`;
    await testDatabase.database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_account_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name
      ) values ($1, $2, $3, $4, 'snow', 'Snow');
    `, [profileId, session.principal.subject, unmatchedKey, permanentPublisherId]);
    await testDatabase.database.query(`
      insert into workshop_profile_usage (profile_id) values ($1)
    `, [profileId]);
    const readOnlyService = createWorkshopReadOnlyIdentityService(
      createDrizzleReadOnlyProfilePersistence(execute),
      () => observedAt,
    );

    await expect(readOnlyService.readActor(session, config)).resolves.toMatchObject({
      profileId,
      publisherId: permanentPublisherId,
    });
    await expect(identityService([secondProfileId]).withMutationActor(
      session,
      config,
      async (actor) => commitWorkshopProfileMutation(actor.publisherId),
    )).resolves.toMatchObject({
      actor: { profileId, publisherId: permanentPublisherId },
      created: false,
      lookupKeyRotated: true,
    });
    const [activeKey] = deriveDiscordSubjectKeyCandidates(session.principal.subject, config);
    const persisted = await testDatabase.database.query<{
      discord_account_id: string;
      discord_subject_key: string;
    }>(`
      select discord_account_id, discord_subject_key from workshop_publisher_profiles
    `);
    expect(persisted.rows).toEqual([{
      discord_account_id: session.principal.subject,
      discord_subject_key: activeKey!.discordSubjectKey,
    }]);
    await expect(tableCount('workshop_profile_usage')).resolves.toBe(1);
  });

  it('prefers the bound Discord account over a legacy HMAC match', async () => {
    const [activeKey] = deriveDiscordSubjectKeyCandidates(session.principal.subject, config);
    const permanentPublisherId = `pub_v1_${'a'.repeat(32)}`;
    await testDatabase.database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_account_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name
      ) values
        ($1, $2, $3, $4, 'snow', 'Snow'),
        ($5, null, $6, $7, 'legacy', 'Legacy')
    `, [
      profileId, session.principal.subject, `dsk_v9_${'f'.repeat(64)}`, permanentPublisherId,
      secondProfileId, activeKey!.discordSubjectKey, `pub_v1_${'b'.repeat(32)}`,
    ]);
    const readOnlyService = createWorkshopReadOnlyIdentityService(
      createDrizzleReadOnlyProfilePersistence(execute),
      () => observedAt,
    );

    await expect(readOnlyService.readActor(session, config)).resolves.toMatchObject({
      profileId,
      publisherId: permanentPublisherId,
    });
  });

  it.each(['readActor', 'withExistingActor'] as const)(
    'backfills a legacy Discord account on the existing %s maintenance path',
    async (path) => {
      const service = identityService();
      await service.withMutationActor(
        session,
        config,
        async () => commitWorkshopProfileMutation('created'),
      );
      const originalProjection = await readPublicProjection();
      await testDatabase.database.query(`
        update workshop_publisher_profiles set discord_account_id = null where profile_id = $1
      `, [profileId]);

      if (path === 'readActor') {
        await expect(service.readActor(session, config)).resolves.toMatchObject({ profileId });
      } else {
        await expect(service.withExistingActor(
          session,
          config,
          async (actor) => actor.profileId,
        )).resolves.toMatchObject({ actor: { profileId }, result: profileId });
      }

      const persisted = await testDatabase.database.query<{ discord_account_id: string }>(`
        select discord_account_id from workshop_publisher_profiles where profile_id = $1
      `, [profileId]);
      expect(persisted.rows).toEqual([{ discord_account_id: session.principal.subject }]);
      await expect(readPublicProjection()).resolves.toEqual(originalProjection);
    },
  );

  it('binds a legacy Discord account in the business transaction and rolls back a rejected mutation', async () => {
    const [activeKey, oldKey] = deriveDiscordSubjectKeyCandidates(session.principal.subject, config);
    const permanentPublisherId = `pub_v1_${'a'.repeat(32)}`;
    await testDatabase.database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name
      ) values ($1, $2, $3, 'snow', 'Snow')
    `, [profileId, oldKey!.discordSubjectKey, permanentPublisherId]);
    await testDatabase.database.query(`
      insert into workshop_profile_usage (profile_id) values ($1)
    `, [profileId]);
    const service = identityService([secondProfileId]);
    const businessError = new Error('business mutation rejected');

    await expect(service.withMutationActor(session, config, async (actor, transaction) => {
      const [profile] = await transaction
        .select({ discordAccountId: workshopPublisherProfiles.discordAccountId })
        .from(workshopPublisherProfiles)
        .where(eq(workshopPublisherProfiles.profileId, actor.profileId));
      expect(profile?.discordAccountId).toBe(session.principal.subject);
      return rollbackWorkshopProfileMutation(businessError);
    })).rejects.toBe(businessError);
    const rolledBack = await testDatabase.database.query<{
      discord_account_id: string | null;
      discord_subject_key: string;
    }>(`
      select discord_account_id, discord_subject_key from workshop_publisher_profiles
    `);
    expect(rolledBack.rows).toEqual([{
      discord_account_id: null,
      discord_subject_key: oldKey!.discordSubjectKey,
    }]);

    await expect(service.withMutationActor(session, config, async (actor, transaction) => {
      const [profile] = await transaction
        .select({ discordAccountId: workshopPublisherProfiles.discordAccountId })
        .from(workshopPublisherProfiles)
        .where(eq(workshopPublisherProfiles.profileId, actor.profileId));
      return commitWorkshopProfileMutation(profile?.discordAccountId);
    })).resolves.toMatchObject({
      actor: { profileId, publisherId: permanentPublisherId },
      created: false,
      result: session.principal.subject,
    });
    const committed = await testDatabase.database.query<{
      discord_account_id: string;
      discord_subject_key: string;
    }>(`
      select discord_account_id, discord_subject_key from workshop_publisher_profiles
    `);
    expect(committed.rows).toEqual([{
      discord_account_id: session.principal.subject,
      discord_subject_key: activeKey!.discordSubjectKey,
    }]);
  });

  it('rejects an HMAC fallback already bound to another Discord account', async () => {
    const [activeKey] = deriveDiscordSubjectKeyCandidates(session.principal.subject, config);
    const otherDiscordAccountId = '234567890123456789';
    await testDatabase.database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_account_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name
      ) values ($1, $2, $3, $4, 'other', 'Other')
    `, [profileId, otherDiscordAccountId, activeKey!.discordSubjectKey, `pub_v1_${'a'.repeat(32)}`]);
    const readOnlyService = createWorkshopReadOnlyIdentityService(
      createDrizzleReadOnlyProfilePersistence(execute),
      () => observedAt,
    );

    await expect(readOnlyService.readActor(session, config)).rejects.toMatchObject({
      code: 'IDENTITY_CONFLICT',
    });
    await expect(identityService().withMutationActor(
      session,
      config,
      async () => commitWorkshopProfileMutation('must not run'),
    )).rejects.toMatchObject({ code: 'IDENTITY_CONFLICT' });
    const persisted = await testDatabase.database.query<{ discord_account_id: string }>(`
      select discord_account_id from workshop_publisher_profiles
    `);
    expect(persisted.rows).toEqual([{ discord_account_id: otherDiscordAccountId }]);
  });

  it('keeps current status, roles and the existing-actor callback in one transaction', async () => {
    const [activeKey] = deriveDiscordSubjectKeyCandidates(
      session.principal.subject,
      config,
    );
    const permanentPublisherId = `pub_v1_${'a'.repeat(32)}`;
    await testDatabase.database.exec(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id, status,
        last_known_username, last_known_display_name
      ) values (
        '${profileId}', '${activeKey!.discordSubjectKey}', '${permanentPublisherId}', 'banned',
        'snow', 'Snow'
      );
      insert into workshop_role_grants (
        role_grant_id, profile_id, role, grant_source
      ) values ('${roleGrantId}', '${profileId}', 'admin', 'bootstrap');
    `);

    await expect(identityService().withExistingActor(
      session,
      config,
      async (resolvedActor, transaction) => {
        const [profile] = await transaction
          .select({ status: workshopPublisherProfiles.status })
          .from(workshopPublisherProfiles)
          .where(eq(workshopPublisherProfiles.profileId, resolvedActor.profileId));
        return {
          databaseStatus: profile?.status,
          roles: resolvedActor.roles,
        };
      },
    )).resolves.toEqual({
      actor: {
        profileId,
        publisherId: permanentPublisherId,
        status: 'banned',
        roles: ['admin'],
      },
      created: false,
      lookupKeyRotated: false,
      result: {
        databaseStatus: 'banned',
        roles: ['admin'],
      },
    });
  });

  it('runs read-only actor queries without locking or updating the profile row', async () => {
    const [, oldKey] = deriveDiscordSubjectKeyCandidates(
      session.principal.subject,
      config,
    );
    const permanentPublisherId = `pub_v1_${'a'.repeat(32)}`;
    const persistedAt = '2026-07-17T00:00:00Z';
    await testDatabase.database.exec(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name,
        identity_snapshot_observed_at, created_at, updated_at, last_seen_at
      ) values (
        '${profileId}', '${oldKey!.discordSubjectKey}', '${permanentPublisherId}',
        'old_name', 'Old Name', '${persistedAt}', '${persistedAt}',
        '${persistedAt}', '${persistedAt}'
      );
      insert into workshop_role_grants (
        role_grant_id, profile_id, role, grant_source
      ) values ('${roleGrantId}', '${profileId}', 'admin', 'bootstrap');
    `);
    const queries: string[] = [];
    const service = identityService(
      [profileId],
      createQueryLoggingExecutor(queries),
      () => observedAt,
    );

    await expect(service.withReadOnlyActor(
      updatedSession,
      config,
      async (resolvedActor) => resolvedActor.profileId,
    )).resolves.toEqual({
      actor: {
        profileId,
        publisherId: permanentPublisherId,
        status: 'active',
        roles: ['admin'],
      },
      result: profileId,
    });

    const profileQueries = queries.filter((query) => (
      /from "workshop_publisher_profiles"/iu.test(query)
    ));
    expect(profileQueries.every((query) => !/for (no key )?update/iu.test(query))).toBe(true);
    expect(queries).not.toEqual(expect.arrayContaining([
      expect.stringMatching(/update "workshop_publisher_profiles"/iu),
    ]));

    const profiles = await testDatabase.database.query<{
      discord_account_id: string | null;
      discord_subject_key: string;
      last_known_username: string;
      last_seen_at: Date;
      status: string;
    }>(`
      select discord_account_id, discord_subject_key, last_known_username, last_seen_at, status
      from workshop_publisher_profiles
      where profile_id = $1
    `, [profileId]);
    expect(profiles.rows).toHaveLength(1);
    expect(profiles.rows[0]).toMatchObject({
      discord_account_id: null,
      discord_subject_key: oldKey!.discordSubjectKey,
      last_known_username: 'old_name',
      status: 'active',
    });
    expect(new Date(profiles.rows[0]!.last_seen_at).toISOString())
      .toBe('2026-07-17T00:00:00.000Z');

    await expect(identityService().withReadOnlyActor(
      updatedSession,
      config,
      async (_resolvedActor, transaction) => transaction
        .update(workshopPublisherProfiles)
        .set({ status: 'banned' })
        .where(eq(workshopPublisherProfiles.profileId, profileId)),
    )).rejects.toBeDefined();
    const afterRejectedWrite = await testDatabase.database.query<{ status: string }>(`
      select status
      from workshop_publisher_profiles
      where profile_id = $1
    `, [profileId]);
    expect(afterRejectedWrite.rows).toEqual([{ status: 'active' }]);

    const callbackError = Object.assign(new Error('private read query'), { code: '57014' });
    await expect(service.withReadOnlyActor(updatedSession, config, async () => {
      throw callbackError;
    })).rejects.toBe(callbackError);
    expect(readWorkshopFailurePhase(callbackError)).toMatchObject({
      phase: 'profile_callback', classification: 'database_query_cancelled', code: '57014',
    });
  });

  it('keeps the common readActor and existing-actor GET paths lock-free inside the touch window', async () => {
    const [activeKey] = deriveDiscordSubjectKeyCandidates(
      session.principal.subject,
      config,
    );
    const permanentPublisherId = `pub_v1_${'a'.repeat(32)}`;
    const persistedAt = '2026-07-18T07:00:00Z';
    const recentlySeenAt = '2026-07-18T07:50:00Z';
    await testDatabase.database.exec(`
      insert into workshop_publisher_profiles (
        profile_id, discord_account_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name, last_known_avatar_hash, public_avatar_url,
        identity_snapshot_observed_at, created_at, updated_at, last_seen_at
      ) values (
        '${profileId}', '${session.principal.subject}', '${activeKey!.discordSubjectKey}', '${permanentPublisherId}',
        'snow', 'Snow', 'a_abcdef123456', 'https://cdn.discordapp.com/avatars/123456789012345678/a_abcdef123456.webp?size=128',
        '${sessionObservedAt.toISOString()}', '${persistedAt}',
        '${persistedAt}', '${recentlySeenAt}'
      );
      insert into workshop_role_grants (
        role_grant_id, profile_id, role, grant_source
      ) values ('${roleGrantId}', '${profileId}', 'admin', 'bootstrap');
    `);
    const queries: string[] = [];
    const service = identityService(
      [profileId],
      createQueryLoggingExecutor(queries),
      () => observedAt,
    );

    await expect(service.readActor(session, config)).resolves.toMatchObject({
      profileId,
      roles: ['admin'],
    });
    await expect(service.withExistingActor(
      session,
      config,
      async (resolvedActor) => resolvedActor.publisherId,
    )).resolves.toMatchObject({
      actor: { profileId, roles: ['admin'] },
      result: permanentPublisherId,
    });

    const profileReads = queries.filter((query) => (
      /from "workshop_publisher_profiles"/iu.test(query)
    ));
    expect(profileReads).toHaveLength(2);
    expect(profileReads).not.toEqual(expect.arrayContaining([
      expect.stringMatching(/for (no key )?update/iu),
    ]));
    expect(queries).not.toEqual(expect.arrayContaining([
      expect.stringMatching(/update "workshop_publisher_profiles"/iu),
    ]));

    const persisted = await testDatabase.database.query<{
      last_seen_at: Date;
      updated_at: Date;
    }>(`
      select last_seen_at, updated_at
      from workshop_publisher_profiles
      where profile_id = $1
    `, [profileId]);
    expect(new Date(persisted.rows[0]!.last_seen_at).toISOString())
      .toBe('2026-07-18T07:50:00.000Z');
    expect(new Date(persisted.rows[0]!.updated_at).toISOString())
      .toBe('2026-07-18T07:00:00.000Z');
  });

  it('advances last seen once across concurrent reads with a bounded database CAS', async () => {
    const [activeKey] = deriveDiscordSubjectKeyCandidates(
      session.principal.subject,
      config,
    );
    const permanentPublisherId = `pub_v1_${'a'.repeat(32)}`;
    const persistedAt = '2026-07-18T07:00:00Z';
    await testDatabase.database.exec(`
      insert into workshop_publisher_profiles (
        profile_id, discord_account_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name, last_known_avatar_hash, public_avatar_url,
        identity_snapshot_observed_at, created_at, updated_at, last_seen_at
      ) values (
        '${profileId}', '${session.principal.subject}', '${activeKey!.discordSubjectKey}', '${permanentPublisherId}',
        'snow', 'Snow', 'a_abcdef123456', 'https://cdn.discordapp.com/avatars/123456789012345678/a_abcdef123456.webp?size=128',
        '${sessionObservedAt.toISOString()}', '${persistedAt}',
        '${persistedAt}', '${persistedAt}'
      );
      create table workshop_identity_update_audit (
        audit_id bigint generated always as identity primary key
      );
      create function workshop_test_audit_last_seen_update()
      returns trigger
      language plpgsql
      as $$
      begin
        insert into workshop_identity_update_audit default values;
        return new;
      end;
      $$;
      create trigger workshop_test_audit_last_seen_update
      after update of last_seen_at on workshop_publisher_profiles
      for each row execute function workshop_test_audit_last_seen_update();
    `);
    const service = identityService();

    const actors = await Promise.all(
      Array.from({ length: 24 }, () => service.readActor(session, config)),
    );
    expect(actors).toHaveLength(24);
    expect(actors.every((resolvedActor) => resolvedActor?.profileId === profileId))
      .toBe(true);

    const audit = await testDatabase.database.query<{ count: number }>(`
      select count(*)::int as count from workshop_identity_update_audit
    `);
    expect(audit.rows).toEqual([{ count: 1 }]);
    const persisted = await testDatabase.database.query<{
      last_seen_at: Date;
      updated_at: Date;
    }>(`
      select last_seen_at, updated_at
      from workshop_publisher_profiles
      where profile_id = $1
    `, [profileId]);
    expect(new Date(persisted.rows[0]!.last_seen_at).toISOString())
      .toBe(observedAt.toISOString());
    expect(new Date(persisted.rows[0]!.updated_at).toISOString())
      .toBe('2026-07-18T07:00:00.000Z');

    const insideWindow = identityService(
      [secondProfileId],
      execute,
      () => new Date('2026-07-18T08:14:59.999Z'),
    );
    await expect(insideWindow.readActor(session, config)).resolves.toMatchObject({
      profileId,
    });
    const unchangedAudit = await testDatabase.database.query<{ count: number }>(`
      select count(*)::int as count from workshop_identity_update_audit
    `);
    expect(unchangedAudit.rows).toEqual([{ count: 1 }]);
  });

  it('uses a short write transaction only for a new verified identity observation', async () => {
    const [activeKey] = deriveDiscordSubjectKeyCandidates(
      session.principal.subject,
      config,
    );
    const permanentPublisherId = `pub_v1_${'a'.repeat(32)}`;
    await testDatabase.database.exec(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name, last_known_avatar_hash,
        identity_snapshot_observed_at, created_at, updated_at, last_seen_at
      ) values (
        '${profileId}', '${activeKey!.discordSubjectKey}', '${permanentPublisherId}',
        'snow', 'Snow', 'a_abcdef123456',
        '${sessionObservedAt.toISOString()}', '2026-07-18T07:00:00Z',
        '2026-07-18T07:00:00Z', '2026-07-18T07:50:00Z'
      );
    `);
    const queries: string[] = [];
    const service = identityService(
      [profileId],
      createQueryLoggingExecutor(queries),
      () => observedAt,
    );

    await expect(service.readActor(updatedSession, config)).resolves.toMatchObject({
      profileId,
    });
    const firstUpdates = queries.filter((query) => (
      /update "workshop_publisher_profiles"/iu.test(query)
    ));
    expect(firstUpdates).toHaveLength(1);
    expect(firstUpdates[0]).toMatch(/"identity_snapshot_observed_at" =/iu);
    expect(firstUpdates[0]).toMatch(/"updated_at" =/iu);
    expect(firstUpdates[0]).not.toMatch(/"last_seen_at" =/iu);
    expect(queries).toEqual(expect.arrayContaining([
      expect.stringMatching(
        /from "workshop_publisher_profiles".+for no key update/iu,
      ),
    ]));

    queries.length = 0;
    await expect(service.readActor(updatedSession, config)).resolves.toMatchObject({
      profileId,
    });
    expect(queries).not.toEqual(expect.arrayContaining([
      expect.stringMatching(/for (no key )?update/iu),
    ]));
    expect(queries).not.toEqual(expect.arrayContaining([
      expect.stringMatching(/update "workshop_publisher_profiles"/iu),
    ]));

    const persisted = await testDatabase.database.query<{
      identity_snapshot_observed_at: Date;
      last_known_display_name: string;
      last_seen_at: Date;
      updated_at: Date;
    }>(`
      select identity_snapshot_observed_at, last_known_display_name,
        last_seen_at, updated_at
      from workshop_publisher_profiles
      where profile_id = $1
    `, [profileId]);
    expect(persisted.rows).toHaveLength(1);
    expect(persisted.rows[0]!.last_known_display_name).toBe('Snow New');
    expect(new Date(persisted.rows[0]!.identity_snapshot_observed_at).toISOString())
      .toBe(updatedSessionObservedAt.toISOString());
    expect(new Date(persisted.rows[0]!.last_seen_at).toISOString())
      .toBe('2026-07-18T07:50:00.000Z');
    expect(new Date(persisted.rows[0]!.updated_at).toISOString())
      .toBe(observedAt.toISOString());
  });

  it('rolls back lookup rotation when an existing-actor query fails', async () => {
    const [, oldKey] = deriveDiscordSubjectKeyCandidates(
      session.principal.subject,
      config,
    );
    const permanentPublisherId = `pub_v1_${'a'.repeat(32)}`;
    await testDatabase.database.exec(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name,
        created_at, updated_at, last_seen_at
      ) values (
        '${profileId}', '${oldKey!.discordSubjectKey}', '${permanentPublisherId}',
        'old_name', 'Old Name', '2026-07-17T00:00:00Z',
        '2026-07-17T00:00:00Z', '2026-07-17T00:00:00Z'
      );
      insert into workshop_role_grants (
        role_grant_id, profile_id, role, grant_source
      ) values ('${roleGrantId}', '${profileId}', 'admin', 'bootstrap');
    `);

    const callbackFailure = new Error('authorized query composition failed');
    await expect(identityService().withExistingActor(
      updatedSession,
      config,
      async (resolvedActor, transaction) => {
        expect(resolvedActor).toMatchObject({
          profileId,
          publisherId: permanentPublisherId,
          status: 'active',
          roles: ['admin'],
        });
        await transaction
          .select({ status: workshopPublisherProfiles.status })
          .from(workshopPublisherProfiles)
          .where(eq(workshopPublisherProfiles.profileId, resolvedActor.profileId));
        throw callbackFailure;
      },
    )).rejects.toBe(callbackFailure);
    expect(readWorkshopFailurePhase(callbackFailure)).toMatchObject({
      phase: 'profile_callback', classification: 'unknown',
    });

    const profiles = await testDatabase.database.query<{
      discord_subject_key: string;
      last_known_username: string;
    }>(`
      select discord_subject_key, last_known_username
      from workshop_publisher_profiles
    `);
    expect(profiles.rows).toEqual([{
      discord_subject_key: oldKey!.discordSubjectKey,
      last_known_username: 'old_name',
    }]);
  });

  it('commits profile, usage and the first business mutation atomically', async () => {
    const service = identityService();
    const outcome = await service.withMutationActor(session, config, async (actor, transaction) => {
      await transaction.insert(workshopPackages).values({
        packageRecordId,
        type: 'mod',
        slug: 'snow',
        ownerProfileId: actor.profileId,
        publisherId: actor.publisherId,
        createdByProfileId: actor.profileId,
      });
      return commitWorkshopProfileMutation(actor.publisherId);
    });

    expect(outcome).toMatchObject({
      actor: { profileId, status: 'active', roles: [] },
      created: true,
      lookupKeyRotated: false,
      result: outcome.actor.publisherId,
    });
    await expect(tableCount('workshop_publisher_profiles')).resolves.toBe(1);
    await expect(tableCount('workshop_profile_usage')).resolves.toBe(1);
    await expect(tableCount('workshop_packages')).resolves.toBe(1);
    const [activeKey] = deriveDiscordSubjectKeyCandidates(session.principal.subject, config);
    const identity = await testDatabase.database.query<{
      discord_account_id: string;
      discord_subject_key: string;
    }>(`
      select discord_account_id, discord_subject_key from workshop_publisher_profiles
    `);
    expect(identity.rows).toEqual([{
      discord_account_id: session.principal.subject,
      discord_subject_key: activeKey!.discordSubjectKey,
    }]);
    await expect(readPublicProjection()).resolves.toEqual({
      publicDisplayName: 'Snow',
      publicProjectionRevision: 0,
      publicProjectionChangedAt: observedAt.toISOString(),
    });

    const repeated = await service.withMutationActor(
      updatedSession,
      config,
      async (actor) => commitWorkshopProfileMutation(actor.publisherId),
    );
    expect(repeated).toMatchObject({
      actor: { profileId, publisherId: outcome.actor.publisherId },
      created: false,
      result: outcome.actor.publisherId,
    });
    await expect(tableCount('workshop_publisher_profiles')).resolves.toBe(1);
    await expect(tableCount('workshop_profile_usage')).resolves.toBe(1);
    await expect(readPublicProjection()).resolves.toEqual({
      publicDisplayName: 'Snow New',
      publicProjectionRevision: 1,
      publicProjectionChangedAt: new Date(observedAt.getTime() + 1).toISOString(),
    });
  });

  it('hands a committed public-profile Registry request to the single Queue', async () => {
    const registryRequestId = '019b1022-8a8e-7a86-96e8-3d458ac39f01';
    const publicProjectionProducer = {
      prepareCurrentPublisherProfile: vi.fn(async () => ({
        requestId: registryRequestId,
      })),
    };
    const deferRegistryRequest = vi.fn();
    const service = createWorkshopIdentityService(
      createDrizzleProfilePersistence(
        execute,
        publicProjectionProducer,
        deferRegistryRequest,
      ),
      () => profileId,
      () => observedAt,
    );
    const created = await service.withMutationActor(
      session,
      config,
      async actor => commitWorkshopProfileMutation(actor.publisherId),
    );

    await expect(service.readActor(updatedSession, config)).resolves.toMatchObject({
      profileId,
      publisherId: created.actor.publisherId,
    });

    expect(publicProjectionProducer.prepareCurrentPublisherProfile)
      .toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        created.actor.publisherId,
      );
    expect(deferRegistryRequest).toHaveBeenCalledExactlyOnceWith(
      registryRequestId,
    );
    await expect(readPublicProjection()).resolves.toMatchObject({
      publicDisplayName: 'Snow New',
      publicProjectionRevision: 1,
    });
  });

  it('repairs a migrated avatar for the already observed session', async () => {
    const [candidate] = deriveDiscordSubjectKeyCandidates(session.principal.subject, config);
    await testDatabase.database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id, last_known_username,
        last_known_display_name, last_known_avatar_hash, public_display_name,
        identity_snapshot_observed_at, created_at, updated_at, last_seen_at
      ) values ($1, $2, $3, $4, $5, $6, $5, $7, $8, $8, $8)
    `, [profileId, candidate!.discordSubjectKey, derivePublisherId(session.principal.subject, config), session.identitySnapshot.username,
      session.identitySnapshot.displayName, session.identitySnapshot.avatarHash, sessionObservedAt, observedAt]);
    const service = identityService([secondProfileId], execute, () => observedAt);
    await service.readActor(session, config);
    const readAvatar = () => testDatabase.database.query<{ public_avatar_url: string; public_projection_revision: number }>(
      'select public_avatar_url, public_projection_revision::int from workshop_publisher_profiles where profile_id = $1', [profileId],
    );
    const expected = { public_avatar_url: `https://cdn.discordapp.com/avatars/${session.principal.subject}/${session.identitySnapshot.avatarHash}.webp?size=128`, public_projection_revision: 1 };
    expect((await readAvatar()).rows).toEqual([expected]);
    await service.readActor(session, config);
    expect((await readAvatar()).rows).toEqual([expected]);
  });

  it('publishes avatar changes and removal without reverting to an older session', async () => {
    const service = identityService([profileId], execute, () => observedAt);
    await service.withMutationActor(
      session,
      config,
      async () => commitWorkshopProfileMutation(undefined),
    );
    const avatarOnlySession = {
      ...session,
      identitySnapshot: {
        ...session.identitySnapshot,
        avatarHash: null,
      },
      issuedAt: Math.floor(updatedSessionObservedAt.getTime() / 1_000),
    };
    await identityService(
      [secondProfileId],
      execute,
      () => new Date('2026-07-18T09:00:00.000Z'),
    ).readActor(avatarOnlySession, config);
    const canonicalEquivalentSession = {
      ...session,
      identitySnapshot: {
        username: 'snow_new',
        displayName: ' Snow ',
        avatarHash: 'abcdef',
      },
      issuedAt: Math.floor(new Date('2026-07-18T07:45:00.000Z').getTime() / 1_000),
    };
    await identityService(
      [thirdProfileId],
      execute,
      () => new Date('2026-07-18T10:00:00.000Z'),
    ).readActor(canonicalEquivalentSession, config);

    await expect(readPublicProjection()).resolves.toEqual({
      publicDisplayName: 'Snow',
      publicProjectionRevision: 2,
      publicProjectionChangedAt: new Date('2026-07-18T10:00:00.000Z').toISOString(),
    });
    await service.readActor(session, config);
    const [stored] = await testDatabase.database.query<{ public_avatar_url: string | null }>(
      'select public_avatar_url from workshop_publisher_profiles where profile_id = $1', [profileId],
    ).then(result => result.rows);
    expect(stored.public_avatar_url).toBe(`https://cdn.discordapp.com/avatars/${session.principal.subject}/abcdef.webp?size=128`);
    const rawSnapshot = await testDatabase.database.query<{
      last_known_avatar_hash: string | null;
      last_known_display_name: string;
      last_known_username: string;
    }>(`
      select last_known_avatar_hash, last_known_display_name, last_known_username
      from workshop_publisher_profiles
      where profile_id = $1
    `, [profileId]);
    expect(rawSnapshot.rows).toEqual([{
      last_known_avatar_hash: 'abcdef',
      last_known_display_name: ' Snow ',
      last_known_username: 'snow_new',
    }]);
  });

  it('leaves the usage lock to the business package boundary', async () => {
    const queries: string[] = [];
    const service = identityService([profileId], createQueryLoggingExecutor(queries));
    await service.withMutationActor(session, config, async (actor, transaction) => {
      const identityUsageQueries = queries.filter((query) => (
        /from "workshop_profile_usage"/iu.test(query)
      ));
      expect(identityUsageQueries).toHaveLength(1);
      expect(identityUsageQueries[0]).not.toMatch(/for update/iu);

      await transaction.insert(workshopPackages).values({
        packageRecordId,
        type: 'mod',
        slug: 'snow',
        ownerProfileId: actor.profileId,
        publisherId: actor.publisherId,
        createdByProfileId: actor.profileId,
      });
      await transaction
        .select({ profileId: workshopProfileUsage.profileId })
        .from(workshopProfileUsage)
        .where(eq(workshopProfileUsage.profileId, actor.profileId))
        .for('update');
      return commitWorkshopProfileMutation(undefined);
    });

    const packageBoundaryIndex = queries.findIndex((query) => (
      /insert into "workshop_packages"/iu.test(query)
    ));
    const domainUsageLockIndex = queries.findIndex((query) => (
      /from "workshop_profile_usage"/iu.test(query) && /for update/iu.test(query)
    ));
    expect(packageBoundaryIndex).toBeGreaterThanOrEqual(0);
    expect(domainUsageLockIndex).toBeGreaterThan(packageBoundaryIndex);
  });

  it('still rejects an existing profile whose usage invariant is missing', async () => {
    const [activeKey] = deriveDiscordSubjectKeyCandidates(
      session.principal.subject,
      config,
    );
    const permanentPublisherId = `pub_v1_${'a'.repeat(32)}`;
    await testDatabase.database.exec(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name
      ) values (
        '${profileId}', '${activeKey!.discordSubjectKey}', '${permanentPublisherId}',
        'snow', 'Snow'
      );
    `);
    let mutationCalled = false;

    await expect(identityService().withMutationActor(
      session,
      config,
      async () => {
        mutationCalled = true;
        return commitWorkshopProfileMutation(undefined);
      },
    )).rejects.toMatchObject({ code: 'PROFILE_USAGE_MISSING' });
    expect(mutationCalled).toBe(false);
    await expect(tableCount('workshop_profile_usage')).resolves.toBe(0);
  });

  it('rolls back first-write identity rows when the business mutation fails', async () => {
    const service = identityService();
    const businessFailure = new Error('business mutation failed');
    await expect(service.withMutationActor(session, config, async (actor, transaction) => {
      await transaction.insert(workshopPackages).values({
        packageRecordId,
        type: 'mod',
        slug: 'snow',
        ownerProfileId: actor.profileId,
        publisherId: actor.publisherId,
        createdByProfileId: actor.profileId,
      });
      throw businessFailure;
    })).rejects.toBe(businessFailure);
    expect(readWorkshopFailurePhase(businessFailure)).toMatchObject({
      phase: 'profile_mutation', classification: 'unknown',
    });

    await expect(tableCount('workshop_publisher_profiles')).resolves.toBe(0);
    await expect(tableCount('workshop_profile_usage')).resolves.toBe(0);
    await expect(tableCount('workshop_packages')).resolves.toBe(0);
  });

  it('rolls back first-write rows when a business failure is returned as data', async () => {
    const service = identityService();
    const businessFailure = new Error('business decision rejected');
    await expect(service.withMutationActor(session, config, async (actor, transaction) => {
      await transaction.insert(workshopPackages).values({
        packageRecordId,
        type: 'mod',
        slug: 'snow',
        ownerProfileId: actor.profileId,
        publisherId: actor.publisherId,
        createdByProfileId: actor.profileId,
      });
      return rollbackWorkshopProfileMutation(businessFailure);
    })).rejects.toBe(businessFailure);
    expect(readWorkshopFailurePhase(businessFailure)).toMatchObject({
      phase: 'profile_mutation', classification: 'unknown',
    });

    await expect(tableCount('workshop_publisher_profiles')).resolves.toBe(0);
    await expect(tableCount('workshop_profile_usage')).resolves.toBe(0);
    await expect(tableCount('workshop_packages')).resolves.toBe(0);
  });

  it.each(['mutation', 'read-only'] as const)(
    'labels %s commit failures only after a successful transaction callback', async (mode) => {
      if (mode === 'read-only') {
        await identityService().withMutationActor(
          session, config, async () => commitWorkshopProfileMutation('created'),
        );
      }
      const commitFailure = Object.assign(new Error('private commit detail'), { code: '40001' });
      const commitFailingExecutor: WorkshopDatabaseExecutor = (operation) => execute(
        (database) => operation(new Proxy(database, {
          get(target, property, receiver) {
            if (property !== 'transaction') return Reflect.get(target, property, receiver);
            return async (...args: Parameters<WorkshopDatabase['transaction']>) => {
              await target.transaction(...args);
              throw commitFailure;
            };
          },
        })),
      );
      const commitService = identityService([profileId], commitFailingExecutor);
      await expect(mode === 'read-only'
        ? commitService.withReadOnlyActor(session, config, async () => 'read')
        : commitService.withMutationActor(
          session, config, async () => commitWorkshopProfileMutation('written'),
        )).rejects.toBe(commitFailure);
      expect(readWorkshopFailurePhase(commitFailure)).toMatchObject({
        phase: 'transaction_commit', classification: 'database_serialization',
      });

      const beginFailure = Object.assign(new Error('private BEGIN detail'), { code: '08006' });
      const beginFailingExecutor: WorkshopDatabaseExecutor = (operation) => operation({
        transaction: async () => { throw beginFailure; },
      } as unknown as WorkshopDatabase);
      const beginService = identityService([secondProfileId], beginFailingExecutor);
      await expect(mode === 'read-only'
        ? beginService.withReadOnlyActor(session, config, async () => 'must not run')
        : beginService.withMutationActor(
          session, config, async () => commitWorkshopProfileMutation('must not run'),
        )).rejects.toBe(beginFailure);
      expect(readWorkshopFailurePhase(beginFailure)).toMatchObject({
        phase: 'profile_prepare', classification: 'database_connection',
      });
    },
  );

  it('records a failed metadata handoff after keeping the committed profile update', async () => {
    const handoffFailure = new Error('private Queue handoff detail');
    const service = createWorkshopIdentityService(
      createDrizzleProfilePersistence(execute, {
        prepareCurrentPublisherProfile: async () => ({
          requestId: '019b1022-8a8e-7a86-96e8-3d458ac39f01',
        }),
      }, () => { throw handoffFailure; }),
      () => profileId,
      () => observedAt,
    );
    await service.withMutationActor(session, config,
      async () => commitWorkshopProfileMutation('created'));

    await expect(service.readActor(updatedSession, config)).rejects.toBe(handoffFailure);
    expect(readWorkshopFailurePhase(handoffFailure)).toMatchObject({
      phase: 'metadata_handoff', classification: 'unknown',
    });
    await expect(readPublicProjection()).resolves.toMatchObject({
      publicDisplayName: 'Snow New', publicProjectionRevision: 1,
    });
  });

  it('rejects an unmarked failure union instead of committing it as a result', async () => {
    const service = identityService();
    await expect(service.withMutationActor(session, config, async (actor, transaction) => {
      await transaction.insert(workshopPackages).values({
        packageRecordId,
        type: 'mod',
        slug: 'snow',
        ownerProfileId: actor.profileId,
        publisherId: actor.publisherId,
        createdByProfileId: actor.profileId,
      });
      return {
        ok: false,
        code: 'BUSINESS_FAILURE',
      } as unknown as WorkshopMutationDecision<string>;
    })).rejects.toMatchObject({
      code: 'WORKSHOP_PROFILE_MUTATION_DECISION_INVALID',
    });

    await expect(tableCount('workshop_publisher_profiles')).resolves.toBe(0);
    await expect(tableCount('workshop_profile_usage')).resolves.toBe(0);
    await expect(tableCount('workshop_packages')).resolves.toBe(0);
  });

  it('lazily rotates an old subject key while preserving public identity and current roles', async () => {
    const [activeKey, oldKey] = deriveDiscordSubjectKeyCandidates(
      session.principal.subject,
      config,
    );
    const permanentPublisherId = `pub_v1_${'a'.repeat(32)}`;
    await testDatabase.database.exec(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name,
        identity_snapshot_observed_at, created_at, updated_at, last_seen_at
      ) values (
        '${profileId}', '${oldKey!.discordSubjectKey}', '${permanentPublisherId}',
        'old_name', 'Old Name', '2026-07-17T00:00:00Z',
        '2026-07-17T00:00:00Z', '2026-07-17T00:00:00Z', '2026-07-17T00:00:00Z'
      );
      insert into workshop_profile_usage (profile_id) values ('${profileId}');
      insert into workshop_role_grants (
        role_grant_id, profile_id, role, grant_source
      ) values ('${roleGrantId}', '${profileId}', 'admin', 'bootstrap');
      insert into workshop_role_grants (
        role_grant_id, profile_id, role, grant_source,
        granted_at, granted_by_profile_id, revoked_at, revoked_by_profile_id
      ) values (
        '${revokedRoleGrantId}', '${profileId}', 'moderator', 'admin',
        '2026-07-17T00:00:00Z', '${profileId}', '2026-07-17T01:00:00Z', '${profileId}'
      );
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id, created_by_profile_id
      ) values (
        '${packageRecordId}', 'mod', 'legacy', '${profileId}',
        '${permanentPublisherId}', '${profileId}'
      );
    `);

    await expect(identityService().readActor(updatedSession, config)).resolves.toEqual({
      profileId,
      publisherId: permanentPublisherId,
      status: 'active',
      roles: ['admin'],
    });
    const profiles = await testDatabase.database.query<{
      discord_subject_key: string;
      publisher_id: string;
      last_known_username: string;
    }>(`
      select discord_subject_key, publisher_id, last_known_username
      from workshop_publisher_profiles
    `);
    expect(profiles.rows).toEqual([{
      discord_subject_key: activeKey!.discordSubjectKey,
      publisher_id: permanentPublisherId,
      last_known_username: 'snow_new',
    }]);
    const packages = await testDatabase.database.query<{
      publisher_id: string;
      owner_profile_id: string;
    }>(`
      select publisher_id, owner_profile_id from workshop_packages
    `);
    expect(packages.rows).toEqual([{
      publisher_id: permanentPublisherId,
      owner_profile_id: profileId,
    }]);

    await testDatabase.database.exec(`
      update workshop_publisher_profiles set status = 'banned' where profile_id = '${profileId}'
    `);
    await expect(identityService().readActor(updatedSession, config)).resolves.toEqual({
      profileId,
      publisherId: permanentPublisherId,
      status: 'banned',
      roles: ['admin'],
    });
    await expect(identityService().withMutationActor(
      updatedSession,
      config,
      async () => commitWorkshopProfileMutation('denied'),
    )).rejects.toMatchObject({ code: 'PROFILE_BANNED' });
  });

  it('rotates lookup keys without letting an older observation regress profile snapshots', async () => {
    const [activeKey, oldKey] = deriveDiscordSubjectKeyCandidates(
      session.principal.subject,
      config,
    );
    const permanentPublisherId = `pub_v1_${'a'.repeat(32)}`;
    await testDatabase.database.exec(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name, last_known_avatar_hash,
        identity_snapshot_observed_at, created_at, updated_at, last_seen_at
      ) values (
        '${profileId}', '${oldKey!.discordSubjectKey}', '${permanentPublisherId}',
        'newer_name', 'Newer Name', 'abcdef',
        '2026-07-19T00:00:00Z', '2026-07-19T00:00:00Z',
        '2026-07-19T00:00:00Z', '2026-07-19T00:00:00Z'
      );
      insert into workshop_profile_usage (profile_id) values ('${profileId}');
    `);

    await expect(identityService().readActor(updatedSession, config)).resolves.toMatchObject({
      profileId,
      publisherId: permanentPublisherId,
    });
    const result = await testDatabase.database.query<{
      discord_subject_key: string;
      last_known_username: string;
      last_known_display_name: string;
      last_known_avatar_hash: string | null;
      identity_snapshot_observed_at: Date;
      updated_at: Date;
      last_seen_at: Date;
    }>(`
      select discord_subject_key, last_known_username, last_known_display_name,
        last_known_avatar_hash, identity_snapshot_observed_at, updated_at, last_seen_at
      from workshop_publisher_profiles
    `);
    expect(result.rows[0]).toMatchObject({
      discord_subject_key: activeKey!.discordSubjectKey,
      last_known_username: 'newer_name',
      last_known_display_name: 'Newer Name',
      last_known_avatar_hash: 'abcdef',
    });
    expect(new Date(result.rows[0]!.identity_snapshot_observed_at).toISOString())
      .toBe('2026-07-19T00:00:00.000Z');
    expect(new Date(result.rows[0]!.updated_at).toISOString()).toBe('2026-07-19T00:00:00.000Z');
    expect(new Date(result.rows[0]!.last_seen_at).toISOString()).toBe('2026-07-19T00:00:00.000Z');
  });

  it('does not let a stale cookie roll back identity while still advancing last seen', async () => {
    const firstRequestAt = new Date('2026-07-18T08:00:00.000Z');
    const lateStaleRequestAt = new Date('2026-07-18T09:00:00.000Z');
    const newerService = identityService(
      [profileId],
      execute,
      () => firstRequestAt,
    );
    await newerService.withMutationActor(
      updatedSession,
      config,
      async (resolvedActor) => commitWorkshopProfileMutation(resolvedActor.profileId),
    );

    await expect(identityService(
      [secondProfileId],
      execute,
      () => lateStaleRequestAt,
    ).readActor(session, config)).resolves.toMatchObject({ profileId });

    const result = await testDatabase.database.query<{
      last_known_username: string;
      last_known_display_name: string;
      last_known_avatar_hash: string | null;
      identity_snapshot_observed_at: Date;
      last_seen_at: Date;
    }>(`
      select last_known_username, last_known_display_name, last_known_avatar_hash,
        identity_snapshot_observed_at, last_seen_at
      from workshop_publisher_profiles
      where profile_id = '${profileId}'
    `);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      last_known_username: updatedSession.identitySnapshot.username,
      last_known_display_name: updatedSession.identitySnapshot.displayName,
      last_known_avatar_hash: updatedSession.identitySnapshot.avatarHash,
    });
    expect(new Date(result.rows[0]!.identity_snapshot_observed_at).toISOString())
      .toBe(updatedSessionObservedAt.toISOString());
    expect(new Date(result.rows[0]!.last_seen_at).toISOString())
      .toBe(lateStaleRequestAt.toISOString());
    await expect(readPublicProjection()).resolves.toEqual({
      publicDisplayName: updatedSession.identitySnapshot.displayName,
      publicProjectionRevision: 0,
      publicProjectionChangedAt: firstRequestAt.toISOString(),
    });
  });

  it('keeps one identity across staged-next rollout, activation and rollback configs', async () => {
    const stagedConfig = readWorkshopIdentityKeyConfig({
      [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring]: JSON.stringify({
        schemaVersion: 1,
        data: {
          active: { keyVersion: 1, key: Buffer.alloc(32, 2).toString('base64') },
          retained: [{ keyVersion: 2, key: Buffer.alloc(32, 1).toString('base64') }],
        },
      }),
      [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey]: JSON.stringify({
        schemaVersion: 1,
        data: { keyVersion: 3, key: Buffer.alloc(32, 3).toString('base64') },
      }),
    });
    const service = identityService();
    const created = await service.withMutationActor(
      session,
      stagedConfig,
      async (resolvedActor) => commitWorkshopProfileMutation(resolvedActor.publisherId),
    );
    const activated = await service.readActor(session, config);
    const rolledBack = await service.readActor(session, stagedConfig);

    expect(activated).toMatchObject({
      profileId: created.actor.profileId,
      publisherId: created.actor.publisherId,
    });
    expect(rolledBack).toMatchObject({
      profileId: created.actor.profileId,
      publisherId: created.actor.publisherId,
    });
    const [stagedActiveKey] = deriveDiscordSubjectKeyCandidates(
      session.principal.subject,
      stagedConfig,
    );
    const rows = await testDatabase.database.query<{
      discord_subject_key: string;
      publisher_id: string;
    }>(`
      select discord_subject_key, publisher_id from workshop_publisher_profiles
    `);
    expect(rows.rows).toEqual([{
      discord_subject_key: stagedActiveKey!.discordSubjectKey,
      publisher_id: created.actor.publisherId,
    }]);
    await expect(tableCount('workshop_publisher_profiles')).resolves.toBe(1);
    await expect(tableCount('workshop_profile_usage')).resolves.toBe(1);
  });

  it('fails closed when retained and active candidates map to different profiles', async () => {
    const [activeKey, oldKey] = deriveDiscordSubjectKeyCandidates(
      session.principal.subject,
      config,
    );
    await testDatabase.database.exec(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name
      ) values
      (
        '${profileId}', '${activeKey!.discordSubjectKey}', 'pub_v1_${'a'.repeat(32)}',
        'active', 'Active'
      ),
      (
        '${secondProfileId}', '${oldKey!.discordSubjectKey}', 'pub_v1_${'b'.repeat(32)}',
        'old', 'Old'
      );
      insert into workshop_profile_usage (profile_id) values
        ('${profileId}'), ('${secondProfileId}');
    `);

    await expect(identityService().readActor(session, config)).rejects.toMatchObject({
      code: 'IDENTITY_CONFLICT',
    });
    const keys = await testDatabase.database.query<{ discord_subject_key: string }>(`
      select discord_subject_key from workshop_publisher_profiles order by profile_id
    `);
    expect(keys.rows).toEqual([
      { discord_subject_key: activeKey!.discordSubjectKey },
      { discord_subject_key: oldKey!.discordSubjectKey },
    ]);
  });

  it('reports a publisher collision without leaving a partial profile or usage row', async () => {
    const collidingPublisherId = derivePublisherId(session.principal.subject, config);
    await testDatabase.database.exec(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name
      ) values (
        '${secondProfileId}', 'dsk_v9_${'f'.repeat(64)}', '${collidingPublisherId}',
        'other', 'Other'
      );
      insert into workshop_profile_usage (profile_id) values ('${secondProfileId}');
    `);

    await expect(identityService().withMutationActor(
      session,
      config,
      async () => commitWorkshopProfileMutation('unused'),
    )).rejects.toMatchObject({ code: 'PUBLISHER_ID_COLLISION' });
    await expect(tableCount('workshop_publisher_profiles')).resolves.toBe(1);
    await expect(tableCount('workshop_profile_usage')).resolves.toBe(1);
  });

  describe('caller-locked mutations', () => {
    async function readTransactionId(transaction: WorkshopDatabaseTransaction) {
      const result = await transaction.execute<{ transaction_id: string | null }>(
        sql`select pg_current_xact_id_if_assigned()::text as transaction_id`,
      );
      return result.rows[0]?.transaction_id ?? null;
    }

    it('starts the mutation without a Profile lock after committing maintenance', async () => {
      const created = await identityService().withMutationActor(
        session,
        config,
        async () => commitWorkshopProfileMutation(null),
      );
      const before = await readPublicProjection();

      const outcome = await identityService(
        [secondProfileId],
        execute,
        () => observedAt,
      ).withCallerLockedMutationActor(
        updatedSession,
        config,
        async (resolvedActor, transaction) => {
          // No transaction ID means this transaction has no row lock or write yet.
          const transactionId = await readTransactionId(transaction);
          const [locked] = await transaction
            .select({ profileId: workshopPublisherProfiles.profileId })
            .from(workshopPublisherProfiles)
            .where(eq(workshopPublisherProfiles.profileId, resolvedActor.profileId))
            .for('update');
          return commitWorkshopProfileMutation({
            transactionId,
            lockedProfileId: locked?.profileId,
            lockedTransactionId: await readTransactionId(transaction),
          });
        },
      );

      expect(outcome).toMatchObject({
        actor: { profileId: created.actor.profileId },
        created: false,
        lookupKeyRotated: false,
        result: {
          transactionId: null,
          lockedProfileId: created.actor.profileId,
          lockedTransactionId: expect.any(String),
        },
      });
      const after = await readPublicProjection();
      expect(after.publicDisplayName).not.toBe(before.publicDisplayName);
      expect(after.publicProjectionRevision).toBe(before.publicProjectionRevision + 1);
    });

    it('locks both Profiles in ID order without blocking foreign key checks', async () => {
      await identityService().withMutationActor(
        session,
        config,
        async () => commitWorkshopProfileMutation(null),
      );
      const queries: string[] = [];

      const outcome = await identityService(
        [secondProfileId],
        createQueryLoggingExecutor(queries),
      ).withCallerLockedMutationActor(
        session,
        config,
        async (actor, transaction) => commitWorkshopProfileMutation(
          await lockWorkshopActorWithProfile(transaction, actor, secondProfileId),
        ),
      );

      expect(outcome.result).toMatchObject({ otherProfileFound: false });
      const locks = queries.filter((query) => (
        /from "workshop_publisher_profiles"/iu.test(query)
        && /for (no key )?update/iu.test(query)
      ));
      expect(locks).toHaveLength(1);
      expect(locks[0]).toMatch(
        /order by "workshop_publisher_profiles"\."profile_id" asc for no key update$/iu,
      );
    });

    it('keeps committed maintenance when the mutation rolls back', async () => {
      await identityService().withMutationActor(
        session,
        config,
        async () => commitWorkshopProfileMutation(null),
      );
      const before = await readPublicProjection();
      const failure = new Error('mutation failed');

      await expect(identityService(
        [secondProfileId],
        execute,
        () => observedAt,
      ).withCallerLockedMutationActor(updatedSession, config, async (_actor, transaction) => {
        await transaction.insert(workshopRoleGrants).values({
          roleGrantId,
          profileId,
          role: 'admin',
          grantSource: 'bootstrap',
        });
        throw failure;
      })).rejects.toBe(failure);

      expect((await readPublicProjection()).publicProjectionRevision)
        .toBe(before.publicProjectionRevision + 1);
      await expect(tableCount('workshop_role_grants')).resolves.toBe(0);
    });

    it('rejects a banned Profile before running the mutation', async () => {
      await identityService().withMutationActor(
        session,
        config,
        async () => commitWorkshopProfileMutation(null),
      );
      await testDatabase.database.query(
        `update workshop_publisher_profiles set status = 'banned' where profile_id = $1`,
        [profileId],
      );
      const mutation = vi.fn(async () => commitWorkshopProfileMutation(null));

      await expect(identityService().withCallerLockedMutationActor(session, config, mutation))
        .rejects.toMatchObject({ code: 'PROFILE_BANNED' });
      expect(mutation).not.toHaveBeenCalled();
    });

    it('rejects an existing Profile without its usage record', async () => {
      await identityService().withMutationActor(
        session,
        config,
        async () => commitWorkshopProfileMutation(null),
      );
      await testDatabase.database.query(
        'delete from workshop_profile_usage where profile_id = $1',
        [profileId],
      );

      await expect(identityService().withCallerLockedMutationActor(
        session,
        config,
        async () => commitWorkshopProfileMutation(null),
      )).rejects.toMatchObject({ code: 'PROFILE_USAGE_MISSING' });
    });

    it('creates a missing Profile atomically with the mutation', async () => {
      const failure = new Error('mutation failed');
      await expect(identityService().withCallerLockedMutationActor(session, config, async () => {
        throw failure;
      })).rejects.toBe(failure);
      await expect(tableCount('workshop_publisher_profiles')).resolves.toBe(0);

      await expect(identityService().withCallerLockedMutationActor(
        session,
        config,
        async () => commitWorkshopProfileMutation('committed'),
      )).resolves.toMatchObject({ created: true, result: 'committed' });
      await expect(tableCount('workshop_profile_usage')).resolves.toBe(1);
    });
  });

  it('converges repeated first writes to one permanent profile and usage record', async () => {
    const service = identityService([profileId, thirdProfileId]);
    const outcomes = await Promise.all([
      service.withMutationActor(
        session,
        config,
        async () => commitWorkshopProfileMutation(packageRecordId),
      ),
      service.withMutationActor(
        session,
        config,
        async () => commitWorkshopProfileMutation(secondPackageRecordId),
      ),
    ]);

    expect(outcomes.map(({ actor: resolvedActor }) => resolvedActor.profileId)).toEqual([
      profileId,
      profileId,
    ]);
    expect(outcomes.map(({ created }) => created)).toEqual([true, false]);
    await expect(tableCount('workshop_publisher_profiles')).resolves.toBe(1);
    await expect(tableCount('workshop_profile_usage')).resolves.toBe(1);
  });
});
