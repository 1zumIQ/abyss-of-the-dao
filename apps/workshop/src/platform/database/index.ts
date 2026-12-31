import 'server-only';

import { createWorkshopDatabaseExecutor } from '@daoyuan/database/workshop/server';
import type { WorkshopTransactionRunner } from '@daoyuan/database/workshop/contract';
import { openWorkshopDatabaseSession } from '#workshop/provider/database';

/** Operation-scoped access to the deployment's configured Workshop database: one session per call. */
export const withWorkshopDb = createWorkshopDatabaseExecutor(openWorkshopDatabaseSession);

/** How a Workshop unit of work opens: one transaction in its own session. */
export function createWorkshopTransactionRunner(
  environment?: Readonly<Record<string, string | undefined>>,
): WorkshopTransactionRunner {
  return (operation) => withWorkshopDb((database) => database.transaction(operation), environment);
}
