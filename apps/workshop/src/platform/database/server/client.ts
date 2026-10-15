import 'server-only';

import {
  openWorkshopDatabaseSession,
} from '#workshop/provider/database';
import type {
  WorkshopDatabase,
  WorkshopDatabaseExecutor,
  WorkshopDatabaseSession,
  WorkshopDatabaseSessionFactory,
} from '@/platform/database/contract';
import { runWorkshopFailurePhase } from '@/platform/observability/server/failure-phase';

export type {
  WorkshopDatabase,
  WorkshopDatabaseExecutor,
  WorkshopDatabaseSession,
  WorkshopDatabaseSessionFactory,
  WorkshopDatabaseTransaction,
} from '@/platform/database/contract';

export function createWorkshopDatabaseExecutor(
  openSession: WorkshopDatabaseSessionFactory = openWorkshopDatabaseSession,
): WorkshopDatabaseExecutor {
  return async function withDatabase<Result>(
    operation: (database: WorkshopDatabase) => Promise<Result>,
    environment: Readonly<Record<string, string | undefined>> = process.env,
  ): Promise<Result> {
    const session = await runWorkshopFailurePhase(
      'database_connect', () => openSession(environment),
    );
    try {
      return await operation(session.db);
    } finally {
      await runWorkshopFailurePhase('database_close', () => session.close());
    }
  };
}

/** Opens the provider-selected session; callers must release it with `close()`. */
export function getWorkshopDb(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Promise<WorkshopDatabaseSession> {
  return runWorkshopFailurePhase(
    'database_connect', () => openWorkshopDatabaseSession(environment),
  );
}

/** Preferred operation-scoped API. */
export const withWorkshopDb = createWorkshopDatabaseExecutor();
