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
import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { eq } from 'drizzle-orm';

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
  rethrowWorkshopProfileMutationRollback,
  runProfileTransaction,
  unwrapMutationDecision,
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
  readActor: (profileId: string) => Promise<WorkshopActor>;
  /** Repeatable-read, read-only transaction; the Profile row stays unlocked. */
  withReadOnlyActor: <Result>(
    profileId: string,
    callback: WorkshopReadOnlyProfileCallback<Transaction, Result>,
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

async function resolveOperatorProfile(
  transaction: WorkshopDatabaseTransaction,
  profileId: string,
  lock: boolean,
): Promise<WorkshopOperatorProfileResolution> {
  const query = transaction
    .select({
      profileId: workshopPublisherProfiles.profileId,
      publisherId: workshopPublisherProfiles.publisherId,
      status: workshopPublisherProfiles.status,
    })
    .from(workshopPublisherProfiles)
    .where(eq(workshopPublisherProfiles.profileId, profileId));
  const [profile] = await (lock ? query.for(WORKSHOP_PROFILE_ROW_LOCK) : query);
  if (!profile) return Object.freeze({ kind: 'missing' });
  const actor = await readWorkshopCurrentActor(transaction, profile);
  if (actor.status !== 'active') return Object.freeze({ kind: 'inactive', actor });
  if (!actor.roles.includes('admin')) {
    return Object.freeze({ kind: 'not-administrator', actor });
  }
  return Object.freeze({ kind: 'administrator', actor });
}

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

async function requireOperatorActor(
  transaction: WorkshopDatabaseTransaction,
  rawProfileId: string,
  lock: boolean,
): Promise<WorkshopActor> {
  return requireOperatorAdministrator(await resolveOperatorProfile(
    transaction,
    workshopProfileIdSchema.parse(rawProfileId),
    lock,
  ));
}

/**
 * Resolves a Profile by its id with its current role grants. Callers run it on
 * every operator request; a revoked grant or ban takes effect immediately.
 */
export function createDrizzleWorkshopOperatorProfileReader(
  execute: WorkshopDatabaseExecutor,
): WorkshopOperatorProfileReader {
  return Object.freeze({
    async readAdministrator(rawProfileId) {
      const profileId = workshopProfileIdSchema.parse(rawProfileId);
      return execute((database) => runProfileTransaction(
        database,
        (transaction) => resolveOperatorProfile(transaction, profileId, false),
        READ_ONLY_TRANSACTION,
      ));
    },
  });
}

/** The read-only operator actor port, for request paths that never mutate. */
export function createDrizzleWorkshopOperatorReadOnlyActors(
  execute: WorkshopDatabaseExecutor,
): WorkshopOperatorReadOnlyActors<WorkshopDatabaseTransaction> {
  return Object.freeze({
    readActor(profileId) {
      return execute((database) => runProfileTransaction(
        database,
        (transaction) => requireOperatorActor(transaction, profileId, false),
        READ_ONLY_TRANSACTION,
      ));
    },

    withReadOnlyActor(profileId, callback) {
      return execute((database) => runProfileTransaction(
        database,
        async (transaction) => {
          const actor = await requireOperatorActor(transaction, profileId, false);
          return Object.freeze({
            actor,
            result: await runFailurePhase(
              'profile_callback', () => callback(actor, transaction),
            ),
          });
        },
        READ_ONLY_TRANSACTION,
      ));
    },
  });
}

/** The complete operator actor port, wired with the identity runtime's executor. */
export function createDrizzleWorkshopOperatorActors(
  execute: WorkshopDatabaseExecutor,
): WorkshopOperatorActors<WorkshopDatabaseTransaction> {
  async function runMutation<Result>(
    profileId: string,
    mutation: WorkshopProfileMutation<WorkshopDatabaseTransaction, Result>,
    lock: boolean,
  ): Promise<WorkshopIdentityMutationOutcome<Result>> {
    try {
      return await execute((database) => runProfileTransaction(
        database,
        async (transaction) => {
          const actor = await requireOperatorActor(transaction, profileId, lock);
          await assertProfileUsageExists(transaction, actor.profileId);
          const result = await runFailurePhase(
            'profile_mutation', async () => unwrapMutationDecision(
              await mutation(actor, transaction),
            ),
          );
          return Object.freeze({
            actor,
            created: false as const,
            lookupKeyRotated: false,
            result,
          });
        },
      ));
    } catch (error) {
      rethrowWorkshopProfileMutationRollback(error);
      throw error;
    }
  }

  return Object.freeze({
    ...createDrizzleWorkshopOperatorReadOnlyActors(execute),

    withExistingActor(profileId, callback) {
      return execute((database) => runProfileTransaction(
        database,
        async (transaction) => {
          const actor = await requireOperatorActor(transaction, profileId, false);
          return Object.freeze({
            actor,
            created: false as const,
            lookupKeyRotated: false,
            result: await runFailurePhase(
              'profile_callback', () => callback(actor, transaction),
            ),
          });
        },
        READ_ONLY_TRANSACTION,
      ));
    },

    withMutationActor(profileId, mutation) {
      return runMutation(profileId, mutation, true);
    },

    withCallerLockedMutationActor(profileId, mutation) {
      return runMutation(profileId, mutation, false);
    },
  });
}
