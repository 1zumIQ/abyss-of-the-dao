import 'server-only';

import type {
  WorkshopDatabase,
  WorkshopDatabaseExecutor,
  WorkshopDatabaseTransaction,
} from '@daoyuan/database/workshop/contract';
import * as Effect from 'effect/Effect';

import { runPromise } from '@daoyuan/effect-kit/run';

/**
 * A Promise port (a provider, a store, a Drizzle query) as one step. Its
 * rejection stays the failure as raised, so callers keep their `instanceof`
 * and `code` checks, and interrupting the step aborts `signal`.
 */
export function portStep<A>(call: (signal: AbortSignal) => PromiseLike<A>): Effect.Effect<A, unknown> {
  return Effect.tryPromise({ try: call, catch: (cause) => cause });
}

/** Runs `operation` on the database that `execute` opens for it. */
export function onDatabase<A>(
  execute: WorkshopDatabaseExecutor,
  operation: (database: WorkshopDatabase) => Effect.Effect<A, unknown>,
  environment?: Parameters<WorkshopDatabaseExecutor>[1],
): Effect.Effect<A, unknown> {
  return portStep((signal) => execute((database) => runPromise(operation(database), { signal }), environment));
}

/** Runs `body` in one Drizzle transaction, which a failure or an interruption rolls back. */
export function inTransaction<A>(
  database: WorkshopDatabase,
  body: (transaction: WorkshopDatabaseTransaction) => Effect.Effect<A, unknown>,
  config?: Parameters<WorkshopDatabase['transaction']>[1],
): Effect.Effect<A, unknown> {
  return portStep((signal) => database.transaction((transaction) => runPromise(body(transaction), { signal }), config));
}
