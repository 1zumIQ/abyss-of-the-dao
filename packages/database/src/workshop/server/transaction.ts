import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { recordFailurePhase, transferFailurePhase } from '@daoyuan/monitoring/failure-phase';

import type {
  WorkshopDatabase,
  WorkshopDatabaseTransaction,
} from '@daoyuan/database/workshop/contract';

/** Retains an operation's failure when Drizzle replaces it with a failed rollback. */
export function runWorkshopTransaction<Result>(
  database: WorkshopDatabase,
  preparationPhase: string,
  callback: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
  config?: Parameters<WorkshopDatabase['transaction']>[1],
): Promise<Result> {
  const startedAt = performance.now();
  let commitStartedAt: number | undefined;
  let callbackError: unknown;
  const prepare = (transaction: WorkshopDatabaseTransaction): Promise<Result> => runPromise(
    portStep(() => callback(transaction)).pipe(
      Effect.tap(() => Effect.sync(() => {
        commitStartedAt = performance.now();
      })),
      Effect.tapError((error) => Effect.sync(() => {
        recordFailurePhase(error, preparationPhase, performance.now() - startedAt);
        callbackError = error;
      })),
    ),
  );
  return runPromise(portStep(() => database.transaction(prepare, config)).pipe(
    Effect.tapError((error) => Effect.sync(() => {
      transferFailurePhase(callbackError, error);
      recordFailurePhase(
        error,
        commitStartedAt === undefined ? preparationPhase : 'transaction_commit',
        performance.now() - (commitStartedAt ?? startedAt),
      );
    })),
    Effect.withSpan('database.run-transaction'),
  ));
}
