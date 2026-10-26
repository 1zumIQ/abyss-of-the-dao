import 'server-only';

import type { WorkshopDatabase, WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { runWorkshopTransaction } from '@daoyuan/database/workshop/server';

export function runProfileTransaction<Result>(
  database: WorkshopDatabase,
  callback: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
  config?: Parameters<WorkshopDatabase['transaction']>[1],
): Promise<Result> {
  return runWorkshopTransaction(database, 'profile_prepare', callback, config);
}
