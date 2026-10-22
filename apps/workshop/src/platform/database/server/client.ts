import 'server-only';

import {
  openWorkshopDatabaseSession,
} from '#workshop/provider/database';
import type {
  WorkshopDatabase,
  WorkshopDatabaseExecutor,
  WorkshopDatabaseSessionFactory,
} from '@/platform/database/contract';
import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';

export type {
  WorkshopDatabase,
  WorkshopDatabaseExecutor,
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

/** Preferred operation-scoped API. */
export const withWorkshopDb = createWorkshopDatabaseExecutor();
