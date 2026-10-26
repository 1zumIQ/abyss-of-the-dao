import 'server-only';

import { createWorkshopDatabaseExecutor } from '@daoyuan/database/workshop/server';
import type {
  WorkshopDatabaseExecutor,
  WorkshopRuntimeDatabaseConfig,
} from '@daoyuan/database/workshop/contract';
import { openWorkshopDatabaseSession } from '#workshop/provider/database';
import { resolveWorkshopProviderDatabaseConfig } from '#workshop/provider/database-config';

/** A new operation-scoped executor over the deployment's configured database. */
export function createWorkshopRuntimeDatabaseExecutor(): WorkshopDatabaseExecutor {
  return createWorkshopDatabaseExecutor(openWorkshopDatabaseSession);
}

/** Operation-scoped access to the deployment's configured Workshop database. */
export const withWorkshopDb = createWorkshopRuntimeDatabaseExecutor();

export function resolveWorkshopRuntimeDatabaseConfig(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopRuntimeDatabaseConfig {
  return resolveWorkshopProviderDatabaseConfig(environment);
}
