import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { withFailurePhase } from '@daoyuan/monitoring/effect';

import type {
  WorkshopDatabase,
  WorkshopDatabaseExecutor,
  WorkshopDatabaseSessionFactory,
} from '@daoyuan/database/workshop/contract';

/** Operation-scoped access: each call opens one session and always closes it. */
export function createWorkshopDatabaseExecutor(
  openSession: WorkshopDatabaseSessionFactory,
): WorkshopDatabaseExecutor {
  return function withDatabase<Result>(
    operation: (database: WorkshopDatabase) => Promise<Result>,
    environment: Readonly<Record<string, string | undefined>> = process.env,
  ): Promise<Result> {
    return runPromise(Effect.acquireUseRelease(
      portStep(() => openSession(environment)).pipe(withFailurePhase('database_connect')),
      (session) => portStep(() => operation(session.db)),
      (session) => portStep(() => session.close()).pipe(withFailurePhase('database_close')),
    ));
  };
}
