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

describe('Workshop identity service', () => {
  it('uses maintained lookup persistence for reads and does not create a missing profile', async () => {
    let capturedLookup: WorkshopProfileLookup | undefined;
    const persistence: WorkshopProfilePersistence<typeof transaction> = {
      async findProfile() {
        throw new Error('Unmaintained read persistence must not be called');
      },
      async findMaintainedProfile(lookup) {
        capturedLookup = lookup;
        return null;
      },
      async withReadOnlyProfile() {
        throw new Error('Read-only profile persistence must not be called');
      },
      async withMaintainedProfile() {
        throw new Error('Existing profile persistence must not be called');
      },
      async withCallerLockedMutationProfile() {
        throw new Error('Caller-locked mutation persistence must not be called');
      },
      async withMutationProfile() {
        throw new Error('Mutation persistence must not be called');
      },
    };
    const service = createWorkshopIdentityService(
      persistence,
      () => profileId,
      () => observedAt,
    );

    await expect(service.readActor(session, config)).resolves.toBeNull();
    expect(capturedLookup).toMatchObject({
      discordAccountId: session.principal.subject,
      identitySnapshot: session.identitySnapshot,
      identitySnapshotObservedAt,
      requestObservedAt: observedAt,
      candidates: [
        { keyVersion: 2, isActive: true },
        { keyVersion: 1, isActive: false },
      ],
    });
  });

  it('runs an existing-profile callback with the current actor and transaction', async () => {
    let capturedLookup: WorkshopProfileLookup | undefined;
    const generateProfileId = vi.fn(() => profileId);
    const persistence: WorkshopProfilePersistence<typeof transaction> = {
      async findProfile() {
        throw new Error('Detached read persistence must not be called');
      },
      async findMaintainedProfile() {
        throw new Error('Detached read persistence must not be called');
      },
      async withReadOnlyProfile() {
        throw new Error('Read-only profile persistence must not be called');
      },
      async withMaintainedProfile(lookup, callback) {
        capturedLookup = lookup;
        return {
          resolution: { actor, created: false, lookupKeyRotated: false },
          result: await callback(actor, transaction),
        };
      },
      async withCallerLockedMutationProfile() {
        throw new Error('Caller-locked mutation persistence must not be called');
      },
      async withMutationProfile() {
        throw new Error('Mutation persistence must not be called');
      },
    };
    const service = createWorkshopIdentityService(
      persistence,
      generateProfileId,
      () => observedAt,
    );

    await expect(service.withExistingActor(
      session,
      config,
      async (resolvedActor, resolvedTransaction) => ({
        profileId: resolvedActor.profileId,
        sameTransaction: resolvedTransaction === transaction,
      }),
    )).resolves.toEqual({
      actor,
      created: false,
      lookupKeyRotated: false,
      result: { profileId, sameTransaction: true },
    });
    expect(capturedLookup).toMatchObject({
      discordAccountId: session.principal.subject,
      identitySnapshot: session.identitySnapshot,
      identitySnapshotObservedAt,
      requestObservedAt: observedAt,
    });
    expect(generateProfileId).not.toHaveBeenCalled();
  });

  it('uses the explicit read-only persistence path for query composition', async () => {
    let capturedLookup: WorkshopProfileLookup | undefined;
    const callback = vi.fn(async (
      resolvedActor: WorkshopActor,
      resolvedTransaction: typeof transaction,
    ) => ({
      profileId: resolvedActor.profileId,
      sameTransaction: resolvedTransaction === transaction,
    }));
    const persistence: WorkshopProfilePersistence<typeof transaction> = {
      async findProfile() {
        throw new Error('Detached read persistence must not be called');
      },
      async findMaintainedProfile() {
        throw new Error('Detached read persistence must not be called');
      },
      async withReadOnlyProfile(lookup, read) {
        capturedLookup = lookup;
        return {
          resolution: { actor },
          result: await read(actor, transaction),
        };
      },
      async withMaintainedProfile() {
        throw new Error('Locked profile persistence must not be called');
      },
      async withCallerLockedMutationProfile() {
        throw new Error('Caller-locked mutation persistence must not be called');
      },
      async withMutationProfile() {
        throw new Error('Mutation persistence must not be called');
      },
    };
    const service = createWorkshopIdentityService(
      persistence,
      () => profileId,
      () => observedAt,
    );

    await expect(service.withReadOnlyActor(session, config, callback)).resolves.toEqual({
      actor,
      result: { profileId, sameTransaction: true },
    });
    expect(capturedLookup).toMatchObject({
      discordAccountId: session.principal.subject,
      identitySnapshot: session.identitySnapshot,
      identitySnapshotObservedAt,
      requestObservedAt: observedAt,
    });
    expect(callback).toHaveBeenCalledOnce();
  });

  it('returns null for a missing existing profile without invoking the callback', async () => {
    const callback = vi.fn(async () => 'must-not-run');
    const generateProfileId = vi.fn(() => profileId);
    const persistence: WorkshopProfilePersistence<typeof transaction> = {
      async findProfile() {
        throw new Error('Detached read persistence must not be called');
      },
      async findMaintainedProfile() {
        throw new Error('Detached read persistence must not be called');
      },
      async withReadOnlyProfile() {
        return null;
      },
      async withMaintainedProfile() {
        return null;
      },
      async withCallerLockedMutationProfile() {
        throw new Error('Caller-locked mutation persistence must not be called');
      },
      async withMutationProfile() {
        throw new Error('Mutation persistence must not be called');
      },
    };
    const service = createWorkshopIdentityService(
      persistence,
      generateProfileId,
      () => observedAt,
    );

    await expect(service.withExistingActor(session, config, callback)).resolves.toBeNull();
    expect(callback).not.toHaveBeenCalled();
    expect(generateProfileId).not.toHaveBeenCalled();
  });

  it('runs a persistent mutation with the resolved current actor and transaction', async () => {
    let capturedInput: WorkshopProfileMutationInput | undefined;
    const persistence: WorkshopProfilePersistence<typeof transaction> = {
      async findProfile() {
        throw new Error('Read persistence must not be called');
      },
      async findMaintainedProfile() {
        throw new Error('Read persistence must not be called');
      },
      async withReadOnlyProfile() {
        throw new Error('Read-only profile persistence must not be called');
      },
      async withMaintainedProfile() {
        throw new Error('Existing profile persistence must not be called');
      },
      async withCallerLockedMutationProfile() {
        throw new Error('Caller-locked mutation persistence must not be called');
      },
      async withMutationProfile(input, mutation) {
        capturedInput = input;
        return {
          resolution: { actor, created: true, lookupKeyRotated: false },
          result: unwrapDecision(await mutation(actor, transaction)),
        };
      },
    };
    const service = createWorkshopIdentityService(
      persistence,
      () => profileId,
      () => observedAt,
    );

    const outcome = await service.withMutationActor(
      session,
      config,
      async (resolvedActor, resolvedTransaction) => commitWorkshopProfileMutation({
        profileId: resolvedActor.profileId,
        sameTransaction: resolvedTransaction === transaction,
      }),
    );

    expect(capturedInput).toMatchObject({
      discordAccountId: session.principal.subject,
      profileId,
      publisherId: 'pub_v3_63946616ac52ea881682e0572e8d0745',
      identitySnapshot: session.identitySnapshot,
      identitySnapshotObservedAt,
      requestObservedAt: observedAt,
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
    const persistence: WorkshopProfilePersistence<typeof transaction> = {
      async findProfile() {
        return { actor: bannedActor };
      },
      async findMaintainedProfile() {
        return { actor: bannedActor, created: false, lookupKeyRotated: false };
      },
      async withReadOnlyProfile(_lookup, callback) {
        return {
          resolution: { actor: bannedActor },
          result: await callback(bannedActor, transaction),
        };
      },
      async withMaintainedProfile(_lookup, callback) {
        return {
          resolution: { actor: bannedActor, created: false, lookupKeyRotated: false },
          result: await callback(bannedActor, transaction),
        };
      },
      async withCallerLockedMutationProfile() {
        throw new Error('Caller-locked mutation persistence must not be called');
      },
      async withMutationProfile(_input, mutation) {
        return {
          resolution: { actor: bannedActor, created: false, lookupKeyRotated: false },
          result: unwrapDecision(await mutation(bannedActor, transaction)),
        };
      },
    };
    const service = createWorkshopIdentityService(
      persistence,
      () => profileId,
      () => observedAt,
    );

    await expect(service.readActor(session, config)).resolves.toEqual(bannedActor);
    await expect(service.withMutationActor(
      session,
      config,
      downstreamMutation,
    )).rejects.toMatchObject({ code: 'PROFILE_BANNED' });
    expect(downstreamMutation).not.toHaveBeenCalled();
  });
});
