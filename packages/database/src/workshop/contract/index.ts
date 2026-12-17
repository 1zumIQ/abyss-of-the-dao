import 'server-only';

import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { resolveWorkshopDeploymentEnvironment } from '@daoyuan/schema/workshop-runtime-environment';

import type * as schema from '@daoyuan/database/workshop/schema';

/** The ILIKE pattern of a non-empty search: a substring in which LIKE wildcards match themselves. */
export function workshopContainsPattern(search: string): string {
  return `%${search.replace(/[\\%_]/gu, '\\$&')}%`;
}

export type WorkshopDatabase = NodePgDatabase<typeof schema>;

/** Shared transaction shape; feature modules must not import it from Identity. */
export type WorkshopDatabaseTransaction = Parameters<
  Parameters<WorkshopDatabase['transaction']>[0]
>[0];

export type WorkshopTransactionRunner<Transaction = WorkshopDatabaseTransaction> = <Result>(
  operation: (transaction: Transaction) => Promise<Result>,
) => Promise<Result>;

export type WorkshopDatabaseSession = Readonly<{
  db: WorkshopDatabase;
  close: () => Promise<void>;
  onFatal?: (listener: () => void) => () => void;
}>;

export type WorkshopDatabaseSessionFactory = (
  environment?: Readonly<Record<string, string | undefined>>,
) => WorkshopDatabaseSession | Promise<WorkshopDatabaseSession>;

export type WorkshopDatabaseExecutor = <Result>(
  operation: (database: WorkshopDatabase) => Promise<Result>,
  environment?: Readonly<Record<string, string | undefined>>,
) => Promise<Result>;

export type WorkshopDatabaseEnvironment = 'preview' | 'production';

export type WorkshopRuntimeDatabaseConfig = Readonly<{
  environment: WorkshopDatabaseEnvironment;
}>;

export type WorkshopDatabaseConfigurationVariable =
  | 'STORAGE_PREVIEW_DATABASE_URL'
  | 'STORAGE_PROD_DATABASE_URL'
  | 'WORKSHOP_DATABASE';

const workshopDatabaseConfigurationErrorIdentities = new WeakSet<object>();

export class WorkshopDatabaseConfigurationError extends Error {
  readonly code = 'WORKSHOP_DATABASE_CONFIGURATION_INVALID';

  constructor(
    readonly environment: WorkshopDatabaseEnvironment,
    readonly variableName: WorkshopDatabaseConfigurationVariable,
    options?: ErrorOptions,
  ) {
    super(`Workshop ${environment} database configuration is invalid`, options);
    this.name = 'WorkshopDatabaseConfigurationError';
    workshopDatabaseConfigurationErrorIdentities.add(this);
  }
}

export function isAuthenticWorkshopDatabaseConfigurationError(
  error: unknown,
): error is WorkshopDatabaseConfigurationError {
  return typeof error === 'object'
    && error !== null
    && workshopDatabaseConfigurationErrorIdentities.has(error);
}

/**
 * The data-isolation environment of the configured database. An invalid
 * deployment environment fails closed as a database configuration error.
 */
export function resolveWorkshopDatabaseEnvironment(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopDatabaseEnvironment {
  try {
    return resolveWorkshopDeploymentEnvironment(environment);
  } catch (error) {
    throw new WorkshopDatabaseConfigurationError('preview', 'WORKSHOP_DATABASE', { cause: error });
  }
}
