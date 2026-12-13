import { workshopPublisherProfiles } from '@daoyuan/database/workshop/schema';
import type {
  WorkshopDatabaseExecutor,
  WorkshopDatabaseTransaction,
} from '@daoyuan/database/workshop/contract';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { createWorkshopPGliteTestDatabase } from '@daoyuan/database/testing/workshop/pglite';
import {
  seedWorkshopProfileUsage,
  seedWorkshopPublisherProfile,
  seedWorkshopRoleGrant,
} from '@daoyuan/database/testing/workshop/fixtures';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';

import { createDrizzleWorkshopOperatorActors } from './operator-profile';
import type { WorkshopIdentityService } from './profile-service';
import {
  commitWorkshopProfileMutation,
  rollbackWorkshopProfileMutation,
} from './profile-persistence';
import { createWorkshopRequestIdentity } from './request-actor';

const operatorToken = 'b3BlcmF0b3ItdG9rZW4tZm9yLXByZXZpZXctMDEyMzQ1Njc4OQ';
const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const environment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  DAOYUAN_ENVIRONMENT: 'preview',
  DAOYUAN_WORKSHOP_OPERATOR_TOKEN: operatorToken,
  DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID: profileId,
});

// An engine per harness rather than one per file: a case holds two harnesses at once.
const openDatabases: WorkshopPGliteTestDatabase[] = [];

afterEach(async () => {
  await Promise.all(openDatabases.splice(0).map((database) => database.close()));
});

function unusedSessionIdentity(): WorkshopIdentityService<WorkshopDatabaseTransaction> {
  const refuse = () => Promise.reject(new Error('The Discord session path must not run'));
  return {
    readActor: refuse,
    withReadOnlyActor: refuse,
    withExistingActor: refuse,
    withMutationActor: refuse,
    withCallerLockedMutationActor: refuse,
  };
}

async function createHarness(roles: readonly 'admin'[] = ['admin']) {
  const testDatabase = await createWorkshopPGliteTestDatabase();
  openDatabases.push(testDatabase);
  const { database, execute } = testDatabase;
  await seedWorkshopPublisherProfile(testDatabase, {
    profileId,
    publisherId,
    lastKnownUsername: 'admin',
    lastKnownDisplayName: 'admin',
  });
  await seedWorkshopProfileUsage(testDatabase, { profileId });
  for (const [index, role] of roles.entries()) {
    await seedWorkshopRoleGrant(testDatabase, {
      roleGrantId: `01890d57-02d8-7cc1-98a1-12345678900${index}`,
      profileId,
      role,
      grantSource: 'bootstrap',
      grantedByProfileId: null,
    });
  }
  const identity = createWorkshopRequestIdentity(
    unusedSessionIdentity(),
    createDrizzleWorkshopOperatorActors(execute),
  );
  return { database, identity };
}

function operatorRequest(token = operatorToken, headers: Record<string, string> = {}): Request {
  return new Request('https://workshop.example/workshop/api/drafts', {
    method: 'POST',
    headers: { ...headers, authorization: `Bearer ${token}` },
  });
}

async function readUsername(
  _actor: unknown,
  transaction: WorkshopDatabaseTransaction,
): Promise<string | undefined> {
  const [profile] = await transaction
    .select({ username: workshopPublisherProfiles.lastKnownUsername })
    .from(workshopPublisherProfiles)
    .where(eq(workshopPublisherProfiles.profileId, profileId));
  return profile?.username;
}

describe('Workshop operator request identity', () => {
  it('acts as the configured administrator for reads and committed mutations', async () => {
    const { database, identity } = await createHarness();
    const actor = { profileId, publisherId, status: 'active', roles: ['admin'] };

    await expect(identity.readActor(operatorRequest(), environment)).resolves.toEqual(actor);
    await expect(identity.withReadOnlyActor(
      operatorRequest(), readUsername, environment,
    )).resolves.toEqual({ actor, result: 'admin' });
    await expect(identity.withExistingActor(
      operatorRequest(), readUsername, environment,
    )).resolves.toMatchObject({ actor, created: false, result: 'admin' });

    for (const run of [identity.withMutationActor, identity.withCallerLockedMutationActor]) {
      await database.query(
        "update workshop_publisher_profiles set last_known_username = 'admin' where profile_id = $1",
        [profileId],
      );
      await expect(run(operatorRequest(), async (resolved, transaction) => {
        await transaction.update(workshopPublisherProfiles)
          .set({ lastKnownUsername: 'renamed' })
          .where(eq(workshopPublisherProfiles.profileId, resolved.profileId));
        return commitWorkshopProfileMutation('saved');
      }, environment)).resolves.toMatchObject({ actor, created: false, result: 'saved' });
      const { rows } = await database.query<{ username: string }>(
        'select last_known_username as username from workshop_publisher_profiles',
      );
      expect(rows).toEqual([{ username: 'renamed' }]);
    }
  });

  it('rolls back a mutation that asks for it and surfaces its error', async () => {
    const { database, identity } = await createHarness();
    const failure = new Error('validation refused');

    await expect(identity.withMutationActor(operatorRequest(), async (resolved, transaction) => {
      await transaction.update(workshopPublisherProfiles)
        .set({ lastKnownUsername: 'discarded' })
        .where(eq(workshopPublisherProfiles.profileId, resolved.profileId));
      return rollbackWorkshopProfileMutation(failure);
    }, environment)).rejects.toBe(failure);
    const { rows } = await database.query<{ username: string }>(
      'select last_known_username as username from workshop_publisher_profiles',
    );
    expect(rows).toEqual([{ username: 'admin' }]);
  });

  it('refuses a configured Profile that is not an active administrator', async () => {
    const nonAdministrator = await createHarness([]);
    await expect(nonAdministrator.identity.readActor(operatorRequest(), environment))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(nonAdministrator.identity.withMutationActor(
      operatorRequest(), async () => commitWorkshopProfileMutation('unused'), environment,
    )).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const banned = await createHarness();
    await banned.database.query(
      "update workshop_publisher_profiles set status = 'banned' where profile_id = $1",
      [profileId],
    );
    await expect(banned.identity.withReadOnlyActor(
      operatorRequest(), readUsername, environment,
    )).rejects.toMatchObject({ code: 'PROFILE_BANNED' });

    await expect(banned.identity.readActor(operatorRequest(), {
      ...environment,
      DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID: '01890d57-02d8-7cc1-98a1-123456789abf',
    })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('never falls back to the session for an unverified Bearer token', async () => {
    const { identity } = await createHarness();
    const forged = operatorRequest('x'.repeat(operatorToken.length), {
      cookie: 'daoyuan-session-preview=value',
    });

    await expect(identity.readActor(forged, environment))
      .rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED' });
    await expect(identity.withMutationActor(
      forged, async () => commitWorkshopProfileMutation('unused'), environment,
    )).rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED' });
  });
});

describe('Cancelled operator reads', () => {
  async function createTrackedHarness() {
    const testDatabase = await createWorkshopPGliteTestDatabase();
    openDatabases.push(testDatabase);
    await seedWorkshopPublisherProfile(testDatabase, {
      profileId,
      publisherId,
      lastKnownUsername: 'admin',
      lastKnownDisplayName: 'admin',
    });
    await seedWorkshopProfileUsage(testDatabase, { profileId });
    await seedWorkshopRoleGrant(testDatabase, {
      roleGrantId: '01890d57-02d8-7cc1-98a1-123456789000',
      profileId,
      role: 'admin',
      grantSource: 'bootstrap',
      grantedByProfileId: null,
    });
    const events: string[] = [];
    // The executor settles once the transaction has ended and its connection is released.
    const execute: WorkshopDatabaseExecutor = async (operation, executorEnvironment) => {
      try {
        return await testDatabase.execute(operation, executorEnvironment);
      } finally {
        events.push('released');
      }
    };
    const identity = createWorkshopRequestIdentity(
      unusedSessionIdentity(),
      createDrizzleWorkshopOperatorActors(execute),
    );
    return { events, identity };
  }

  function cancellableRequest() {
    const controller = new AbortController();
    const request = new Request('https://workshop.example/workshop/api/drafts', {
      headers: { authorization: `Bearer ${operatorToken}` },
      signal: controller.signal,
    });
    return { controller, request };
  }

  it('rejects a read cancelled before the actor resolves and never runs its callback', async () => {
    const { events, identity } = await createTrackedHarness();
    const { controller, request } = cancellableRequest();
    const reason = new Error('client left');

    const read = identity.withReadOnlyActor(request, async () => {
      events.push('callback');
      return 'read';
    }, environment);
    controller.abort(reason);

    await expect(read).rejects.toBe(reason);
    expect(events).toEqual(['released']);
  });

  it('hands the callback the cancellation and starts no query after it', async () => {
    const { events, identity } = await createTrackedHarness();
    const { controller, request } = cancellableRequest();
    const reason = new Error('client left');

    const read = identity.withReadOnlyActor(request, async (actor, transaction, signal) => {
      const first = readUsername(actor, transaction);
      controller.abort(reason);
      await first;
      events.push('first query');
      if (signal.aborted) return 'stopped';
      events.push('second query');
      return readUsername(actor, transaction);
    }, environment);

    await expect(read).rejects.toBe(reason);
    expect(events).toEqual(['first query', 'released']);
  });

  it('releases the transaction only after a callback that ignores the cancellation settles', async () => {
    const { events, identity } = await createTrackedHarness();
    const { controller, request } = cancellableRequest();
    const reason = new Error('client left');

    const read = identity.withReadOnlyActor(request, async (actor, transaction) => {
      controller.abort(reason);
      const username = await readUsername(actor, transaction);
      events.push('callback settled');
      return username;
    }, environment);

    await expect(read).rejects.toBe(reason);
    expect(events).toEqual(['callback settled', 'released']);
  });
});
