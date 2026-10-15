import 'server-only';

import type {
  WorkshopDatabase,
  WorkshopDatabaseTransaction,
} from '@/platform/database/server';
import { recordWorkshopFailurePhase } from '@/platform/observability/server/failure-phase';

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
  try {
    return await database.transaction(async (transaction) => {
      const result = await callback(transaction);
      commitStartedAt = phaseTime();
      return result;
    }, config);
  } catch (error) {
    recordWorkshopFailurePhase(
      error,
      commitStartedAt === undefined ? 'profile_prepare' : 'transaction_commit',
      phaseTime() - (commitStartedAt ?? startedAt),
    );
    throw error;
  }
}
