import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import { describe, expect, it, vi } from 'vitest';

import {
  readWorkshopIdentityKeyConfig,
  WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES,
} from './config';
import type {
  WorkshopMutationDecision,
  WorkshopProfileLookup,
  WorkshopProfileMutationInput,
  WorkshopProfilePersistence,
} from './profile-persistence';
import { commitWorkshopProfileMutation } from './profile-persistence';
import { createWorkshopIdentityService } from './profile-service';

const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const observedAt = new Date('2026-07-18T08:00:00.000Z');
const identitySnapshotObservedAt = new Date('2026-07-18T07:30:00.000Z');
const transaction = Object.freeze({ transaction: true });
const session = {
  principal: { provider: 'discord' as const, subject: '123456789012345678' },
  identitySnapshot: {
    username: 'snow',
    displayName: 'Snow',
    avatarHash: 'a_abcdef123456',
  },
  issuedAt: Math.floor(identitySnapshotObservedAt.getTime() / 1_000),
};
const actor: WorkshopActor = {
  profileId,
  publisherId,
  status: 'active',
  roles: [],
};

function unwrapDecision<Result>(decision: WorkshopMutationDecision<Result>): Result {
  if (decision.status === 'rollback') throw decision.error;
  return decision.value;
}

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

type Persistence = WorkshopProfilePersistence<typeof transaction>;

/** Persistence whose every path fails unless the test supplies it. */
function persistenceWith(overrides: Partial<Persistence>): Persistence {
  const unexpected = (path: string) => async () => {
    throw new Error(`${path} persistence must not be called`);
  };
  return {
    findProfile: unexpected('findProfile'),
    findMaintainedProfile: unexpected('findMaintainedProfile'),
    withReadOnlyProfile: unexpected('withReadOnlyProfile'),
    withMaintainedProfile: unexpected('withMaintainedProfile'),
    withCallerLockedMutationProfile: unexpected('withCallerLockedMutationProfile'),
    withMutationProfile: unexpected('withMutationProfile'),
    ...overrides,
  };
}

function serviceWith(persistence: Persistence, generateProfileId = () => profileId) {
  return createWorkshopIdentityService(persistence, generateProfileId, () => observedAt);
}

const expectedLookup = {
  discordAccountId: session.principal.subject,
  identitySnapshot: session.identitySnapshot,
  identitySnapshotObservedAt,
  requestObservedAt: observedAt,
};

async function reportActorAndTransaction(
  resolvedActor: WorkshopActor,
  resolvedTransaction: typeof transaction,
) {
  return {
    profileId: resolvedActor.profileId,
    sameTransaction: resolvedTransaction === transaction,
  };
}

describe('Workshop identity service', () => {
  it('uses maintained lookup persistence for reads and does not create a missing profile', async () => {
    let capturedLookup: WorkshopProfileLookup | undefined;
    const service = serviceWith(persistenceWith({
      async findMaintainedProfile(lookup) {
        capturedLookup = lookup;
        return null;
      },
    }));

    await expect(service.readActor(session, config)).resolves.toBeNull();
    expect(capturedLookup).toMatchObject({
      ...expectedLookup,
      candidates: [
        { keyVersion: 2, isActive: true },
        { keyVersion: 1, isActive: false },
      ],
    });
  });

  it('runs an existing-profile callback with the current actor and transaction', async () => {
    let capturedLookup: WorkshopProfileLookup | undefined;
    const generateProfileId = vi.fn(() => profileId);
    const service = serviceWith(persistenceWith({
      async withMaintainedProfile(lookup, callback) {
        capturedLookup = lookup;
        return {
          resolution: { actor, created: false, lookupKeyRotated: false },
          result: await callback(actor, transaction),
        };
      },
    }), generateProfileId);

    await expect(service.withExistingActor(session, config, reportActorAndTransaction))
      .resolves.toEqual({
        actor,
        created: false,
        lookupKeyRotated: false,
        result: { profileId, sameTransaction: true },
      });
    expect(capturedLookup).toMatchObject(expectedLookup);
    expect(generateProfileId).not.toHaveBeenCalled();
  });

  it('uses the explicit read-only persistence path for query composition', async () => {
    let capturedLookup: WorkshopProfileLookup | undefined;
    const callback = vi.fn(reportActorAndTransaction);
    const service = serviceWith(persistenceWith({
      async withReadOnlyProfile(lookup, read) {
        capturedLookup = lookup;
        return {
          resolution: { actor },
          result: await read(actor, transaction, new AbortController().signal),
        };
      },
    }));

    await expect(service.withReadOnlyActor(session, config, callback)).resolves.toEqual({
      actor,
      result: { profileId, sameTransaction: true },
    });
    expect(capturedLookup).toMatchObject(expectedLookup);
    expect(callback).toHaveBeenCalledOnce();
  });

  it('returns null for a missing existing profile without invoking the callback', async () => {
    const callback = vi.fn(async () => 'must-not-run');
    const generateProfileId = vi.fn(() => profileId);
    const service = serviceWith(persistenceWith({
      async withReadOnlyProfile() {
        return null;
      },
      async withMaintainedProfile() {
        return null;
      },
    }), generateProfileId);

    await expect(service.withExistingActor(session, config, callback)).resolves.toBeNull();
    expect(callback).not.toHaveBeenCalled();
    expect(generateProfileId).not.toHaveBeenCalled();
  });

  it('runs a persistent mutation with the resolved current actor and transaction', async () => {
    let capturedInput: WorkshopProfileMutationInput | undefined;
    const service = serviceWith(persistenceWith({
      async withMutationProfile(input, mutation) {
        capturedInput = input;
        return {
          resolution: { actor, created: true, lookupKeyRotated: false },
          result: unwrapDecision(await mutation(actor, transaction)),
        };
      },
    }));

    const outcome = await service.withMutationActor(
      session,
      config,
      async (resolvedActor, resolvedTransaction) => commitWorkshopProfileMutation(
        await reportActorAndTransaction(resolvedActor, resolvedTransaction),
      ),
    );

    expect(capturedInput).toMatchObject({
      ...expectedLookup,
      profileId,
      publisherId: 'pub_v3_63946616ac52ea881682e0572e8d0745',
    });
    expect(outcome).toEqual({
      actor,
      created: true,
      lookupKeyRotated: false,
      result: { profileId, sameTransaction: true },
    });
  });

  it('preserves a banned actor for reads but denies its mutation callback', async () => {
    const bannedActor: WorkshopActor = {
      ...actor,
      status: 'banned',
      roles: ['admin'],
    };
    const downstreamMutation = vi.fn(async () => (
      commitWorkshopProfileMutation('should-not-run')
    ));
    const service = serviceWith(persistenceWith({
      async findProfile() {
        return { actor: bannedActor };
      },
      async findMaintainedProfile() {
        return { actor: bannedActor, created: false, lookupKeyRotated: false };
      },
      async withReadOnlyProfile(_lookup, callback) {
        return {
          resolution: { actor: bannedActor },
          result: await callback(bannedActor, transaction, new AbortController().signal),
        };
      },
      async withMaintainedProfile(_lookup, callback) {
        return {
          resolution: { actor: bannedActor, created: false, lookupKeyRotated: false },
          result: await callback(bannedActor, transaction),
        };
      },
      async withMutationProfile(_input, mutation) {
        return {
          resolution: { actor: bannedActor, created: false, lookupKeyRotated: false },
          result: unwrapDecision(await mutation(bannedActor, transaction)),
        };
      },
    }));

    await expect(service.readActor(session, config)).resolves.toEqual(bannedActor);
    await expect(service.withMutationActor(
      session,
      config,
      downstreamMutation,
    )).rejects.toMatchObject({ code: 'PROFILE_BANNED' });
    expect(downstreamMutation).not.toHaveBeenCalled();
  });
});
