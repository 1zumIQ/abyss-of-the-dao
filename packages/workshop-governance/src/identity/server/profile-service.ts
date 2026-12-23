import 'server-only';

import {
  WorkshopIdentityError,
  workshopProfileIdSchema,
} from '@daoyuan/workshop-governance/identity/domain';
import type { VerifiedAuthSession } from '@daoyuan/auth/contracts';
import { v7 as uuidv7 } from 'uuid';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

import type { WorkshopIdentityKeyConfig } from './config';
import {
  derivePublisherId,
} from './identifiers';
import type {
  WorkshopActorOutcome,
  WorkshopExistingProfileCallback,
  WorkshopProfileMutation,
  WorkshopProfilePersistence,
} from './profile-persistence';
import {
  createWorkshopIdentityLookup,
  createWorkshopReadOnlyIdentityService,
  type WorkshopIdentityClock,
  type WorkshopReadOnlyIdentityService,
} from './read-only-identity';

export type { WorkshopIdentityClock } from './read-only-identity';
export type { WorkshopActorOutcome } from './profile-persistence';

type WorkshopProfileIdGenerator = () => string;

export type WorkshopIdentityService<Transaction> =
  WorkshopReadOnlyIdentityService<Transaction> & Readonly<{
  withExistingActor: <Result>(
    session: VerifiedAuthSession,
    config: WorkshopIdentityKeyConfig,
    callback: WorkshopExistingProfileCallback<Transaction, Result>,
  ) => Promise<WorkshopActorOutcome<Result> | null>;
  withMutationActor: <Result>(
    session: VerifiedAuthSession,
    config: WorkshopIdentityKeyConfig,
    mutation: WorkshopProfileMutation<Transaction, Result>,
  ) => Promise<WorkshopActorOutcome<Result>>;
  withCallerLockedMutationActor: <Result>(
    session: VerifiedAuthSession,
    config: WorkshopIdentityKeyConfig,
    mutation: WorkshopProfileMutation<Transaction, Result>,
  ) => Promise<WorkshopActorOutcome<Result>>;
}>;

function requireActiveMutationActor<Transaction, Result>(
  mutation: WorkshopProfileMutation<Transaction, Result>,
): WorkshopProfileMutation<Transaction, Result> {
  return (actor, transaction) => runPromise(actor.status === 'active'
    ? portStep(() => mutation(actor, transaction))
    : Effect.fail(new WorkshopIdentityError(
      'PROFILE_BANNED',
      'The Workshop publisher profile is not active',
    )));
}

export function createWorkshopIdentityService<Transaction>(
  persistence: WorkshopProfilePersistence<Transaction>,
  generateProfileId: WorkshopProfileIdGenerator = uuidv7,
  now: WorkshopIdentityClock = () => new Date(),
): WorkshopIdentityService<Transaction> {
  const readOnlyIdentity = createWorkshopReadOnlyIdentityService(persistence, now);

  return Object.freeze({
    ...readOnlyIdentity,

    readActor(rawSession, config) {
      return runPromise(Effect.gen(function* () {
        const { lookup } = createWorkshopIdentityLookup(rawSession, config, now);
        return yield* awaitPort(persistence.findMaintainedProfile(lookup));
      }));
    },

    withExistingActor(rawSession, config, callback) {
      return runPromise(Effect.gen(function* () {
        const { lookup } = createWorkshopIdentityLookup(rawSession, config, now);
        return yield* awaitPort(persistence.withMaintainedProfile(lookup, callback));
      }));
    },

    withMutationActor(rawSession, config, mutation) {
      return runPromise(Effect.gen(function* () {
        const { session, lookup } = createWorkshopIdentityLookup(rawSession, config, now);
        return yield* awaitPort(persistence.withMutationProfile({
          ...lookup,
          profileId: workshopProfileIdSchema.parse(generateProfileId()),
          publisherId: derivePublisherId(session.principal.subject, config),
        }, requireActiveMutationActor(mutation)));
      }));
    },

    withCallerLockedMutationActor(rawSession, config, mutation) {
      return runPromise(Effect.gen(function* () {
        const { session, lookup } = createWorkshopIdentityLookup(rawSession, config, now);
        return yield* awaitPort(persistence.withCallerLockedMutationProfile({
          ...lookup,
          profileId: workshopProfileIdSchema.parse(generateProfileId()),
          publisherId: derivePublisherId(session.principal.subject, config),
        }, requireActiveMutationActor(mutation)));
      }));
    },
  });
}
