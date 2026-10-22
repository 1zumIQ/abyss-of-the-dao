import 'server-only';

import type {
  WorkshopDatabase,
  WorkshopDatabaseTransaction,
} from '@/platform/database/server';
import { recordFailurePhase, transferFailurePhase } from '@daoyuan/monitoring/failure-phase';

function phaseTime(): number {
  try {
    return performance.now();
  } catch {
    return 0;
  }
}

export async function runProfileTransaction<Result>(
  database: WorkshopDatabase,
  callback: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
  config?: Parameters<WorkshopDatabase['transaction']>[1],
): Promise<Result> {
  const startedAt = phaseTime();
  let commitStartedAt: number | undefined;
  let callbackError: unknown;
  try {
    return await database.transaction(async (transaction) => {
      try {
        const result = await callback(transaction);
        commitStartedAt = phaseTime();
        return result;
      } catch (error) {
        recordFailurePhase(error, 'profile_prepare', phaseTime() - startedAt);
        callbackError = error;
        throw error;
      }
    }, config);
  } catch (error) {
    // Drizzle can replace the callback error when its rollback also fails.
    transferFailurePhase(callbackError, error);
    recordFailurePhase(
      error,
      commitStartedAt === undefined ? 'profile_prepare' : 'transaction_commit',
      phaseTime() - (commitStartedAt ?? startedAt),
    );
    throw error;
  }
}
