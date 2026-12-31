import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { withFailurePhase } from '@daoyuan/monitoring/effect';

import {
  isAuthenticWorkshopDatabaseConfigurationError,
  type WorkshopDatabase,
  type WorkshopDatabaseExecutor,
  type WorkshopDatabaseSessionFactory,
} from '@daoyuan/database/workshop/contract';

/**
 * No session could be opened, so the operation never ran. The driver reports
 * a lost socket as a bare `TypeError` or a timeout message; this names the
 * failed component for every operation that met it and keeps that as `cause`.
 */
class WorkshopDatabaseConnectError extends Error {
  readonly _tag = 'WorkshopDatabaseConnectError';
  readonly component = 'database';
  readonly reason = 'connect-failed';
  readonly code = 'WORKSHOP_DATABASE_CONNECT_FAILED';

  constructor(options: ErrorOptions) {
    super('The Workshop database connection could not be opened', options);
    this.name = 'WorkshopDatabaseConnectError';
  }
}

/** An invalid configuration already names itself, and is no outage. */
function connectFailure(cause: unknown): unknown {
  return isAuthenticWorkshopDatabaseConfigurationError(cause) ? cause : new WorkshopDatabaseConnectError({ cause });
}

/** Operation-scoped access: each call opens one session and always closes it. */
export function createWorkshopDatabaseExecutor(
  openSession: WorkshopDatabaseSessionFactory,
): WorkshopDatabaseExecutor {
  return function withDatabase<Result>(
    operation: (database: WorkshopDatabase) => Promise<Result>,
    environment: Readonly<Record<string, string | undefined>> = process.env,
  ): Promise<Result> {
    return runPromise(Effect.acquireUseRelease(
      portStep(() => openSession(environment)).pipe(
        Effect.mapError(connectFailure),
        withFailurePhase('database_connect'),
      ),
      (session) => portStep(() => operation(session.db)),
      (session) => portStep(() => session.close()).pipe(withFailurePhase('database_close')),
    ));
  };
}
