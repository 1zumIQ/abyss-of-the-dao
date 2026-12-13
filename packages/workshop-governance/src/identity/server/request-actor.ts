import 'server-only';

import {
  WorkshopIdentityError,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import type {
  WorkshopExistingActorOutcome,
  WorkshopIdentityMutationOutcome,
  WorkshopIdentityService,
} from './profile-service';
import { verifyWorkshopOperatorBearer } from './operator-credential';
import type { WorkshopOperatorActors } from './operator-profile';
import {
  commitWorkshopProfileMutation,
  type WorkshopExistingProfileCallback,
  type WorkshopProfileMutation,
} from './profile-persistence';
import {
  createWorkshopReadOnlyRequestIdentity,
  hasWorkshopSession,
  resolveWorkshopRequestIdentity,
  type WorkshopIdentityClock,
  type WorkshopReadOnlyRequestIdentity,
  type WorkshopRequestAdmission,
} from './read-only-identity';


export type WorkshopRequestIdentity<Transaction> = Readonly<{
  readActor: (
    request: Request,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<WorkshopActor | null>;
  withExistingActor: <Result>(
    request: Request,
    callback: WorkshopExistingProfileCallback<Transaction, Result>,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<WorkshopExistingActorOutcome<Result> | null>;
  withMutationActor: <Result>(
    request: Request,
    mutation: WorkshopProfileMutation<Transaction, Result>,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<WorkshopIdentityMutationOutcome<Result>>;
}>;

export type WorkshopCallerLockedRequestIdentity<Transaction> = Readonly<{
  /** See WorkshopProfilePersistence.withCallerLockedMutationProfile. */
  withCallerLockedMutationActor: <Result>(
    request: Request,
    mutation: WorkshopProfileMutation<Transaction, Result>,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<WorkshopIdentityMutationOutcome<Result>>;
}>;

/**
 * A request carrying the verified operator Bearer token acts as the configured
 * operator Profile (see WorkshopOperatorActors); any other request uses its
 * verified Discord session, verified at `now`.
 */
export function createWorkshopRequestIdentity<Transaction>(
  identityService: WorkshopIdentityService<Transaction>,
  operators?: WorkshopOperatorActors<Transaction>,
  admit?: WorkshopRequestAdmission,
  now?: WorkshopIdentityClock,
): WorkshopRequestIdentity<Transaction>
  & WorkshopCallerLockedRequestIdentity<Transaction>
  & WorkshopReadOnlyRequestIdentity<Transaction> {
  const readOnlyIdentity = createWorkshopReadOnlyRequestIdentity(identityService, operators, admit, now);
  function requireIdentity(request: Request, environment: WorkshopEnvironment) {
    return Effect.gen(function* () {
      const actor = yield* resolveWorkshopRequestIdentity(request, environment, operators, admit, now);
      if (!actor) {
        return yield* Effect.fail(new WorkshopIdentityError(
          'AUTHENTICATION_REQUIRED',
          'A verified Discord session is required for Workshop mutations',
        ));
      }
      return actor;
    });
  }
  return Object.freeze({
    ...readOnlyIdentity,

    withExistingActor(request, callback, environment = process.env) {
      return runPromise(Effect.gen(function* () {
        const actor = yield* resolveWorkshopRequestIdentity(request, environment, operators, admit, now);
        if (!actor) return null;
        return yield* portStep(() => actor.kind === 'operator'
          ? actor.operators.withExistingActor(actor.profileId, callback)
          : identityService.withExistingActor(actor.session, actor.config, callback));
      }));
    },

    withMutationActor(request, mutation, environment = process.env) {
      return runPromise(Effect.gen(function* () {
        const actor = yield* requireIdentity(request, environment);
        return yield* portStep(() => actor.kind === 'operator'
          ? actor.operators.withMutationActor(actor.profileId, mutation)
          : identityService.withMutationActor(actor.session, actor.config, mutation));
      }));
    },

    withCallerLockedMutationActor(request, mutation, environment = process.env) {
      return runPromise(Effect.gen(function* () {
        const actor = yield* requireIdentity(request, environment);
        return yield* portStep(() => actor.kind === 'operator'
          ? actor.operators.withCallerLockedMutationActor(actor.profileId, mutation)
          : identityService.withCallerLockedMutationActor(actor.session, actor.config, mutation));
      }));
    },
  });
}

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

/**
 * Runs one mutation as the request's (lazily provisioned) actor and commits
 * its result; a thrown error rolls the transaction back.
 */
export function runCommittedWorkshopMutation<Transaction, Result>(
  identity: Pick<WorkshopRequestIdentity<Transaction>, 'withMutationActor'>,
  request: Request,
  mutation: (actor: WorkshopActor, transaction: Transaction) => Promise<Result>,
  environment?: WorkshopEnvironment,
): Promise<Result> {
  return runPromise(Effect.map(
    portStep(() => identity.withMutationActor(request, committed(mutation), environment)),
    (outcome) => outcome.result,
  ));
}

/**
 * Commits a mutation that takes the actor's Profile lock itself. See
 * WorkshopProfilePersistence.withCallerLockedMutationProfile.
 */
export function runCommittedCallerLockedWorkshopMutation<Transaction, Result>(
  identity: WorkshopCallerLockedRequestIdentity<Transaction>,
  request: Request,
  mutation: (actor: WorkshopActor, transaction: Transaction) => Promise<Result>,
  environment?: WorkshopEnvironment,
): Promise<Result> {
  return runPromise(Effect.map(
    portStep(() => identity.withCallerLockedMutationActor(request, committed(mutation), environment)),
    (outcome) => outcome.result,
  ));
}

/** The profile mutation that commits what `mutation` returns; its failure rolls back. */
function committed<Transaction, Result>(
  mutation: (actor: WorkshopActor, transaction: Transaction) => Promise<Result>,
): WorkshopProfileMutation<Transaction, Result> {
  return (actor, transaction) => runPromise(Effect.map(
    portStep(() => mutation(actor, transaction)),
    commitWorkshopProfileMutation,
  ));
}

/**
 * Rejects a request that resolved no Workshop actor: a verified operator token
 * or session without a usable profile is forbidden, anything else must sign in
 * first. A presented but unverified Bearer token never falls back to cookies.
 */
export function rejectMissingWorkshopActor(
  request: Request,
  denials: Readonly<{ authenticationRequired: string; forbidden: string }>,
  environment?: WorkshopEnvironment,
  hasSession: (
    request: Request,
    environment?: WorkshopEnvironment,
  ) => Promise<boolean> = hasWorkshopSession,
): Promise<never> {
  return runPromise(Effect.gen(function* () {
    const operator = verifyWorkshopOperatorBearer(request, environment ?? process.env);
    if (operator.kind === 'verified') {
      return yield* Effect.fail(new WorkshopIdentityError('FORBIDDEN', denials.forbidden));
    }
    if (operator.kind === 'absent' && (yield* portStep(() => hasSession(request, environment)))) {
      return yield* Effect.fail(new WorkshopIdentityError('FORBIDDEN', denials.forbidden));
    }
    return yield* Effect.fail(
      new WorkshopIdentityError('AUTHENTICATION_REQUIRED', denials.authenticationRequired),
    );
  }));
}
