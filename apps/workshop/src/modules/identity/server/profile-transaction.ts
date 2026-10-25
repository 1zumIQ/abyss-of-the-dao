import 'server-only';

import type {
  WorkshopDatabase,
  WorkshopDatabaseTransaction,
} from '@/platform/database/server';
import { runWorkshopTransaction } from '@/platform/database/server/transaction';

export function runProfileTransaction<Result>(
  database: WorkshopDatabase,
  callback: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
  config?: Parameters<WorkshopDatabase['transaction']>[1],
): Promise<Result> {
  return runWorkshopTransaction(database, 'profile_prepare', callback, config);
}
