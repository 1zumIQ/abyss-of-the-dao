import 'server-only';

import {
  WorkshopIdentityError,
  workshopProfileIdSchema,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  WORKSHOP_PROFILE_ROW_LOCK,
  workshopPublisherProfiles,
} from '@daoyuan/database/workshop/schema';
import type {
  WorkshopDatabaseExecutor,
  WorkshopDatabaseTransaction,
} from '@daoyuan/database/workshop/contract';
import { withFailurePhase } from '@daoyuan/monitoring/effect';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, onDatabase, promiseFunction, settledPortStep } from '@daoyuan/effect-kit/ports';

import { readWorkshopCurrentActor } from './drizzle-read-only-profile-persistence';
import type {
  WorkshopExistingActorOutcome,
  WorkshopExistingProfileCallback,
  WorkshopIdentityMutationOutcome,
  WorkshopProfileMutation,
  WorkshopReadOnlyActorOutcome,
  WorkshopReadOnlyProfileCallback,
} from './profile-persistence';
import {
  assertProfileUsageExists,
  inProfileTransaction,
  runWorkshopProfileMutation,
  workshopProfileMutationFailure,
} from './profile-transaction';

/**
 * The configured operator Profile as seen by one request. Only `administrator`
 * grants operator authority; the other outcomes name why it was refused.
 */
export type WorkshopOperatorProfileResolution =
  | Readonly<{ kind: 'administrator'; actor: WorkshopActor }>
  | Readonly<{ kind: 'missing' }>
  | Readonly<{ kind: 'inactive'; actor: WorkshopActor }>
  | Readonly<{ kind: 'not-administrator'; actor: WorkshopActor }>;

export type WorkshopOperatorProfileReader = Readonly<{
  readAdministrator: (profileId: string) => Promise<WorkshopOperatorProfileResolution>;
}>;

/**
 * The verified operator token acting as its configured Profile on existing
 * Workshop routes. Every method re-reads that Profile and refuses it unless it
 * is an active administrator: a missing or non-administrator Profile is
 * FORBIDDEN, an inactive one PROFILE_BANNED. It never creates a Profile and
 * never performs Discord identity maintenance.
 */
export type WorkshopOperatorReadOnlyActors<Transaction> = Readonly<{
  readActor: (profileId: string, signal?: AbortSignal) => Promise<WorkshopActor>;
  /** Repeatable-read, read-only transaction; the Profile row stays unlocked. */
  withReadOnlyActor: <Result>(
    profileId: string,
    callback: WorkshopReadOnlyProfileCallback<Transaction, Result>,
    signal?: AbortSignal,
  ) => Promise<WorkshopReadOnlyActorOutcome<Result>>;
}>;

export type WorkshopOperatorActors<Transaction> =
  WorkshopOperatorReadOnlyActors<Transaction> & Readonly<{
  /** Repeatable-read, read-only transaction, like a session's existing-actor read. */
  withExistingActor: <Result>(
    profileId: string,
    callback: WorkshopExistingProfileCallback<Transaction, Result>,
  ) => Promise<WorkshopExistingActorOutcome<Result>>;
  /** Locks the operator Profile row before the mutation runs. */
  withMutationActor: <Result>(
    profileId: string,
    mutation: WorkshopProfileMutation<Transaction, Result>,
  ) => Promise<WorkshopIdentityMutationOutcome<Result>>;
  /**
   * Leaves the operator Profile row unlocked; the mutation takes its own lock
   * and must re-read the actor under it.
   */
  withCallerLockedMutationActor: <Result>(
    profileId: string,
    mutation: WorkshopProfileMutation<Transaction, Result>,
  ) => Promise<WorkshopIdentityMutationOutcome<Result>>;
}>;

const READ_ONLY_TRANSACTION = Object.freeze({
  isolationLevel: 'repeatable read',
  accessMode: 'read only',
} as const);

const resolveOperatorProfile = Effect.fn('governance.resolve-operator-profile')(function* (
  transaction: WorkshopDatabaseTransaction,
  profileId: string,
  lock: boolean,
): Effect.fn.Return<WorkshopOperatorProfileResolution, unknown> {
  const query = transaction
    .select({
      profileId: workshopPublisherProfiles.profileId,
      publisherId: workshopPublisherProfiles.publisherId,
      status: workshopPublisherProfiles.status,
    })
    .from(workshopPublisherProfiles)
    .where(eq(workshopPublisherProfiles.profileId, profileId));
  const [profile] = yield* awaitPort(lock ? query.for(WORKSHOP_PROFILE_ROW_LOCK) : query);
  if (!profile) return Object.freeze({ kind: 'missing' });
  const actor = yield* readWorkshopCurrentActor(transaction, profile);
  if (actor.status !== 'active') return Object.freeze({ kind: 'inactive', actor });
  if (!actor.roles.includes('admin')) {
    return Object.freeze({ kind: 'not-administrator', actor });
  }
  return Object.freeze({ kind: 'administrator', actor });
});

function requireOperatorAdministrator(
  resolution: WorkshopOperatorProfileResolution,
): WorkshopActor {
  switch (resolution.kind) {
    case 'administrator':
      return resolution.actor;
    case 'inactive':
      throw new WorkshopIdentityError(
        'PROFILE_BANNED',
        'The configured operator Profile is not active',
      );
    case 'missing':
      throw new WorkshopIdentityError(
        'FORBIDDEN',
        'The configured operator Profile does not exist',
      );
    case 'not-administrator':
      throw new WorkshopIdentityError(
        'FORBIDDEN',
        'The configured operator Profile is not an administrator',
      );
  }
}

const requireOperatorActor = Effect.fn('governance.require-operator-actor')(function* (
  transaction: WorkshopDatabaseTransaction,
  rawProfileId: string,
  lock: boolean,
): Effect.fn.Return<WorkshopActor, unknown> {
  return requireOperatorAdministrator(yield* resolveOperatorProfile(
    transaction,
    workshopProfileIdSchema.parse(rawProfileId),
    lock,
  ));
});

/**
 * Resolves a Profile by its id with its current role grants. Callers run it on
 * every operator request; a revoked grant or ban takes effect immediately.
 */
export function createDrizzleWorkshopOperatorProfileReader(
  execute: WorkshopDatabaseExecutor,
): WorkshopOperatorProfileReader {
  return Object.freeze({
    readAdministrator: promiseFunction(Effect.fn('governance.read-operator-administrator')(function* (
      rawProfileId: string,
    ) {
      const profileId = workshopProfileIdSchema.parse(rawProfileId);
      return yield* inReadOnlyTransaction(
        execute,
        (transaction) => resolveOperatorProfile(transaction, profileId, false),
      );
    })),
  });
}

function inReadOnlyTransaction<Result>(
  execute: WorkshopDatabaseExecutor,
  body: (transaction: WorkshopDatabaseTransaction) => Effect.Effect<Result, unknown>,
): Effect.Effect<Result, unknown> {
  return onDatabase(execute, (database) => inProfileTransaction(database, body, READ_ONLY_TRANSACTION));
}

function withOperatorCallback<Result>(
  execute: WorkshopDatabaseExecutor,
  profileId: string,
  callback: WorkshopReadOnlyProfileCallback<WorkshopDatabaseTransaction, Result>,
): Effect.Effect<Readonly<{ actor: WorkshopActor; result: Result }>, unknown> {
  return inReadOnlyTransaction(execute, (transaction) => Effect.gen(function* () {
    const actor = yield* requireOperatorActor(transaction, profileId, false);
    const result = yield* settledPortStep((stop) => callback(actor, transaction, stop)).pipe(
      withFailurePhase('profile_callback'),
    );
    return Object.freeze({ actor, result });
  }));
}

/** The read-only operator actor port, for request paths that never mutate. */
export function createDrizzleWorkshopOperatorReadOnlyActors(
  execute: WorkshopDatabaseExecutor,
): WorkshopOperatorReadOnlyActors<WorkshopDatabaseTransaction> {
  return Object.freeze({
    readActor: (profileId, signal) => runPromise(inReadOnlyTransaction(
      execute,
      (transaction) => requireOperatorActor(transaction, profileId, false),
    ), { signal }),
    withReadOnlyActor: (profileId, callback, signal) => runPromise(
      withOperatorCallback(execute, profileId, callback),
      { signal },
    ),
  });
}

/** The complete operator actor port, wired with the identity runtime's executor. */
export function createDrizzleWorkshopOperatorActors(
  execute: WorkshopDatabaseExecutor,
): WorkshopOperatorActors<WorkshopDatabaseTransaction> {
  function runMutation<Result>(
    profileId: string,
    mutation: WorkshopProfileMutation<WorkshopDatabaseTransaction, Result>,
    lock: boolean,
  ): Promise<WorkshopIdentityMutationOutcome<Result>> {
    return runPromise(onDatabase(execute, (database) => inProfileTransaction(
      database,
      (transaction) => Effect.gen(function* () {
        const actor = yield* requireOperatorActor(transaction, profileId, lock);
        yield* assertProfileUsageExists(transaction, actor.profileId);
        const result = yield* runWorkshopProfileMutation(mutation, actor, transaction);
        return Object.freeze({
          actor,
          created: false as const,
          lookupKeyRotated: false,
          result,
        });
      }),
    )).pipe(Effect.mapError(workshopProfileMutationFailure)));
  }

  return Object.freeze({
    ...createDrizzleWorkshopOperatorReadOnlyActors(execute),

    withExistingActor: (profileId, callback) => runPromise(
      withOperatorCallback(execute, profileId, callback).pipe(Effect.map(({ actor, result }) => Object.freeze({
        actor,
        created: false as const,
        lookupKeyRotated: false,
        result,
      }))),
    ),

    withMutationActor(profileId, mutation) {
      return runMutation(profileId, mutation, true);
    },

    withCallerLockedMutationActor(profileId, mutation) {
      return runMutation(profileId, mutation, false);
    },
  });
}
