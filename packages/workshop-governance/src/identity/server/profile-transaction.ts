import 'server-only';

import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabase, WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopProfileUsage } from '@daoyuan/database/workshop/schema';
import { runWorkshopTransaction } from '@daoyuan/database/workshop/server';
import { isExpectedRejection, markExpectedRejection } from '@daoyuan/monitoring/expected-rejection';
import { transferFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { eq } from 'drizzle-orm';
import { withFailurePhase } from '@daoyuan/monitoring/effect';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep, withLent } from '@daoyuan/effect-kit/ports';

import type { WorkshopMutationDecision, WorkshopProfileMutation } from './profile-persistence';

export function runProfileTransaction<Result>(
  database: WorkshopDatabase,
  callback: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
  config?: Parameters<WorkshopDatabase['transaction']>[1],
): Promise<Result> {
  return runWorkshopTransaction(database, 'profile_prepare', callback, config);
}

/** Runs `body` in one profile transaction, which a failure or an interruption rolls back. */
export function inProfileTransaction<Result>(
  database: WorkshopDatabase,
  body: (transaction: WorkshopDatabaseTransaction) => Effect.Effect<Result, unknown>,
  config?: Parameters<WorkshopDatabase['transaction']>[1],
): Effect.Effect<Result, unknown> {
  return withLent((use) => runProfileTransaction(database, use, config), body);
}

class WorkshopProfileMutationRollback extends Error {
  constructor(readonly reason: unknown, options?: ErrorOptions) {
    super('Workshop profile mutation requested a transaction rollback', options);
    this.name = 'WorkshopProfileMutationRollback';
    if (isExpectedRejection(reason)) markExpectedRejection(this);
  }
}

class WorkshopProfileMutationContractError extends Error {
  readonly code = 'WORKSHOP_PROFILE_MUTATION_DECISION_INVALID';

  constructor(options?: ErrorOptions) {
    super('Workshop profile mutation did not return an explicit transaction decision', options);
    this.name = 'WorkshopProfileMutationContractError';
  }
}

/**
 * Returns a committed mutation's value inside its transaction, or throws so the
 * transaction rolls back. Pair it with workshopProfileMutationFailure outside
 * the transaction to surface the mutation's own rollback error.
 */
export function unwrapMutationDecision<Result>(
  decision: WorkshopMutationDecision<Result>,
): Result {
  if (typeof decision !== 'object' || decision === null) {
    throw new WorkshopProfileMutationContractError();
  }
  if (decision.status === 'commit' && Object.hasOwn(decision, 'value')) {
    return decision.value;
  }
  if (decision.status === 'rollback' && Object.hasOwn(decision, 'error')) {
    throw new WorkshopProfileMutationRollback(decision.error);
  }
  throw new WorkshopProfileMutationContractError();
}

/** A requested rollback's own error; any other error as it is. */
export function workshopProfileMutationFailure(error: unknown): unknown {
  if (error instanceof WorkshopProfileMutationRollback) {
    transferFailurePhase(error, error.reason);
    return error.reason;
  }
  return error;
}

/**
 * Runs a profile mutation inside its transaction and returns its committed
 * value; a rollback decision fails so the transaction rolls back. Map the
 * failure with workshopProfileMutationFailure outside the transaction.
 */
export function runWorkshopProfileMutation<Transaction, Result>(
  mutation: WorkshopProfileMutation<Transaction, Result>,
  actor: Parameters<WorkshopProfileMutation<Transaction, Result>>[0],
  transaction: Transaction,
): Effect.Effect<Result, unknown> {
  return portStep(() => mutation(actor, transaction)).pipe(
    Effect.flatMap((decision) => Effect.try({
      try: () => unwrapMutationDecision(decision),
      catch: (error) => error,
    })),
    withFailurePhase('profile_mutation'),
  );
}

/**
 * Checks the identity invariant without taking a quota lock. Business mutations
 * own their lock order and acquire usage only after their package/object boundary.
 */
export const assertProfileUsageExists = Effect.fn('governance.assert-profile-usage-exists')(function* (
  transaction: WorkshopDatabaseTransaction,
  profileId: string,
): Effect.fn.Return<void, unknown> {
  const [usage] = yield* awaitPort(transaction
    .select({ profileId: workshopProfileUsage.profileId })
    .from(workshopProfileUsage)
    .where(eq(workshopProfileUsage.profileId, profileId)));
  if (!usage) {
    throw new WorkshopIdentityError(
      'PROFILE_USAGE_MISSING',
      'Workshop publisher usage record is missing',
    );
  }
});
