import 'server-only';

import {
  WorkshopIdentityError,
  workshopProfileIdSchema,
} from '@daoyuan/workshop-governance/identity/domain';
import type { VerifiedAuthSession } from '@daoyuan/auth/contracts';
import { v7 as uuidv7 } from 'uuid';

import type { WorkshopIdentityKeyConfig } from './config';
import {
  derivePublisherId,
} from './identifiers';
import type {
  WorkshopExistingProfileCallback,
  WorkshopExistingProfileResolution,
  WorkshopProfileMutation,
  WorkshopProfilePersistence,
  WorkshopProfileResolution,
} from './profile-persistence';
import {
  createWorkshopIdentityLookup,
  createWorkshopReadOnlyIdentityService,
  type WorkshopIdentityClock,
  type WorkshopReadOnlyIdentityService,
} from './read-only-identity';

export type {
  WorkshopIdentityClock,
  WorkshopReadOnlyActorOutcome,
} from './read-only-identity';

type WorkshopProfileIdGenerator = () => string;

export type WorkshopIdentityMutationOutcome<Result> = WorkshopProfileResolution & Readonly<{
  result: Result;
}>;

export type WorkshopExistingActorOutcome<Result> = WorkshopExistingProfileResolution & Readonly<{
  result: Result;
}>;

export type WorkshopIdentityService<Transaction> =
  WorkshopReadOnlyIdentityService<Transaction> & Readonly<{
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
  withCallerLockedMutationActor: <Result>(
    session: VerifiedAuthSession,
    config: WorkshopIdentityKeyConfig,
    mutation: WorkshopProfileMutation<Transaction, Result>,
  ) => Promise<WorkshopIdentityMutationOutcome<Result>>;
}>;

function requireActiveMutationActor<Transaction, Result>(
  mutation: WorkshopProfileMutation<Transaction, Result>,
): WorkshopProfileMutation<Transaction, Result> {
  return async (actor, transaction) => {
    if (actor.status !== 'active') {
      throw new WorkshopIdentityError(
        'PROFILE_BANNED',
        'The Workshop publisher profile is not active',
      );
    }
    return mutation(actor, transaction);
  };
}

export function createWorkshopIdentityService<Transaction>(
  persistence: WorkshopProfilePersistence<Transaction>,
  generateProfileId: WorkshopProfileIdGenerator = uuidv7,
  now: WorkshopIdentityClock = () => new Date(),
): WorkshopIdentityService<Transaction> {
  const readOnlyIdentity = createWorkshopReadOnlyIdentityService(persistence, now);

  return Object.freeze({
    ...readOnlyIdentity,

    async readActor(rawSession, config) {
      const { lookup } = createWorkshopIdentityLookup(rawSession, config, now);
      const resolution = await persistence.findMaintainedProfile(lookup);
      return resolution?.actor ?? null;
    },

    async withExistingActor(rawSession, config, callback) {
      const { lookup } = createWorkshopIdentityLookup(rawSession, config, now);
      const outcome = await persistence.withMaintainedProfile(lookup, callback);
      if (!outcome) return null;
      return Object.freeze({
        ...outcome.resolution,
        result: outcome.result,
      });
    },

    async withMutationActor(rawSession, config, mutation) {
      const { session, lookup } = createWorkshopIdentityLookup(rawSession, config, now);
      const outcome = await persistence.withMutationProfile({
        ...lookup,
        profileId: workshopProfileIdSchema.parse(generateProfileId()),
        publisherId: derivePublisherId(session.principal.subject, config),
      }, requireActiveMutationActor(mutation));
      return Object.freeze({
        ...outcome.resolution,
        result: outcome.result,
      });
    },

    async withCallerLockedMutationActor(rawSession, config, mutation) {
      const { session, lookup } = createWorkshopIdentityLookup(rawSession, config, now);
      const outcome = await persistence.withCallerLockedMutationProfile({
        ...lookup,
        profileId: workshopProfileIdSchema.parse(generateProfileId()),
        publisherId: derivePublisherId(session.principal.subject, config),
      }, requireActiveMutationActor(mutation));
      return Object.freeze({
        ...outcome.resolution,
        result: outcome.result,
      });
    },
  });
}
