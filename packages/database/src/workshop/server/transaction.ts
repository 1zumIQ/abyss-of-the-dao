import 'server-only';

import { recordFailurePhase, transferFailurePhase } from '@daoyuan/monitoring/failure-phase';

import type {
  WorkshopDatabase,
  WorkshopDatabaseTransaction,
} from '@daoyuan/database/workshop/contract';

/** Retains an operation's failure when Drizzle replaces it with a failed rollback. */
export async function runWorkshopTransaction<Result>(
  database: WorkshopDatabase,
  preparationPhase: string,
  callback: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
  config?: Parameters<WorkshopDatabase['transaction']>[1],
): Promise<Result> {
  const startedAt = performance.now();
  let commitStartedAt: number | undefined;
  let callbackError: unknown;
  try {
    return await database.transaction(async (transaction) => {
      try {
        const result = await callback(transaction);
        commitStartedAt = performance.now();
        return result;
      } catch (error) {
        recordFailurePhase(error, preparationPhase, performance.now() - startedAt);
        callbackError = error;
        throw error;
      }
    }, config);
  } catch (error) {
    transferFailurePhase(callbackError, error);
    recordFailurePhase(
      error,
      commitStartedAt === undefined ? preparationPhase : 'transaction_commit',
      performance.now() - (commitStartedAt ?? startedAt),
    );
    throw error;
  }
}
