import 'server-only';

import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';

import type {
  WorkshopDatabase,
  WorkshopDatabaseExecutor,
  WorkshopDatabaseSessionFactory,
} from '@daoyuan/database/workshop/contract';

/** Operation-scoped access: each call opens one session and always closes it. */
export function createWorkshopDatabaseExecutor(
  openSession: WorkshopDatabaseSessionFactory,
): WorkshopDatabaseExecutor {
  return async function withDatabase<Result>(
    operation: (database: WorkshopDatabase) => Promise<Result>,
    environment: Readonly<Record<string, string | undefined>> = process.env,
  ): Promise<Result> {
    const session = await runFailurePhase(
      'database_connect', () => openSession(environment),
    );
    try {
      return await operation(session.db);
    } finally {
      await runFailurePhase('database_close', () => session.close());
    }
  };
}
