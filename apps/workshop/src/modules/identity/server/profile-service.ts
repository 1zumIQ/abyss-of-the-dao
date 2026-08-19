import 'server-only';

import {
  WorkshopIdentityError,
  workshopProfileIdSchema,
  type WorkshopActor,
} from '@/modules/identity/domain';
import {
  verifiedAuthSessionSchema,
  type VerifiedAuthSession,
} from '@daoyuan/auth/contracts';
import { v7 as uuidv7 } from 'uuid';

import type { WorkshopIdentityKeyConfig } from './config';
import {
  deriveDiscordSubjectKeyCandidates,
  derivePublisherId,
} from './identifiers';
import type {
  WorkshopExistingProfileCallback,
  WorkshopExistingProfileResolution,
  WorkshopProfileMutation,
  WorkshopProfilePersistence,
  WorkshopProfileResolution,
  WorkshopReadOnlyProfileCallback,
} from './profile-persistence';

export type WorkshopProfileIdGenerator = () => string;
export type WorkshopIdentityClock = () => Date;

export type WorkshopIdentityMutationOutcome<Result> = WorkshopProfileResolution & Readonly<{
  result: Result;
}>;

export type WorkshopExistingActorOutcome<Result> = WorkshopExistingProfileResolution & Readonly<{
  result: Result;
}>;

export type WorkshopReadOnlyActorOutcome<Result> = Readonly<{
  actor: WorkshopActor;
  result: Result;
}>;

export type WorkshopIdentityService<Transaction> = Readonly<{
  readActor: (
    session: VerifiedAuthSession,
    config: WorkshopIdentityKeyConfig,
  ) => Promise<WorkshopActor | null>;
  withReadOnlyActor: <Result>(
    session: VerifiedAuthSession,
    config: WorkshopIdentityKeyConfig,
    callback: WorkshopReadOnlyProfileCallback<Transaction, Result>,
  ) => Promise<WorkshopReadOnlyActorOutcome<Result> | null>;
  withExistingActor: <Result>(
    session: VerifiedAuthSession,
    config: WorkshopIdentityKeyConfig,
    callback: WorkshopExistingProfileCallback<Transaction, Result>,
  ) => Promise<WorkshopExistingActorOutcome<Result> | null>;
  withMutationActor: <Result>(
    session: VerifiedAuthSession,
    config: WorkshopIdentityKeyConfig,
    mutation: WorkshopProfileMutation<Transaction, Result>,
  ) => Promise<WorkshopIdentityMutationOutcome<Result>>;
}>;

export function createWorkshopIdentityService<Transaction>(
  persistence: WorkshopProfilePersistence<Transaction>,
  generateProfileId: WorkshopProfileIdGenerator = uuidv7,
  now: WorkshopIdentityClock = () => new Date(),
): WorkshopIdentityService<Transaction> {
  function createLookup(
    rawSession: VerifiedAuthSession,
    config: WorkshopIdentityKeyConfig,
  ) {
    const session = verifiedAuthSessionSchema.parse(rawSession);
    return Object.freeze({
      session,
      lookup: Object.freeze({
        candidates: deriveDiscordSubjectKeyCandidates(session.principal.subject, config),
        identitySnapshot: session.identitySnapshot,
        identitySnapshotObservedAt: new Date(session.issuedAt * 1_000),
        requestObservedAt: now(),
      }),
    });
  }

  return Object.freeze({
    async readActor(rawSession, config) {
      const { lookup } = createLookup(rawSession, config);
      const resolution = await persistence.findProfile(lookup);
      return resolution?.actor ?? null;
    },

    async withReadOnlyActor(rawSession, config, callback) {
      const { lookup } = createLookup(rawSession, config);
      const outcome = await persistence.withReadOnlyProfile(lookup, callback);
      if (!outcome) return null;
      return Object.freeze({
        actor: outcome.resolution.actor,
        result: outcome.result,
      });
    },

    async withExistingActor(rawSession, config, callback) {
      const { lookup } = createLookup(rawSession, config);
      const outcome = await persistence.withMaintainedProfile(lookup, callback);
      if (!outcome) return null;
      return Object.freeze({
        ...outcome.resolution,
        result: outcome.result,
      });
    },

    async withMutationActor(rawSession, config, mutation) {
      const { session, lookup } = createLookup(rawSession, config);
      const outcome = await persistence.withMutationProfile({
        ...lookup,
        profileId: workshopProfileIdSchema.parse(generateProfileId()),
        publisherId: derivePublisherId(session.principal.subject, config),
      }, async (actor, transaction) => {
        if (actor.status !== 'active') {
          throw new WorkshopIdentityError(
            'PROFILE_BANNED',
            'The Workshop publisher profile is not active',
          );
        }
        return mutation(actor, transaction);
      });
      return Object.freeze({
        ...outcome.resolution,
        result: outcome.result,
      });
    },
  });
}
