import 'server-only';

import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { resolveWorkshopDeploymentEnvironment } from '@daoyuan/schema/workshop-runtime-environment';

import type * as schema from '@daoyuan/database/workshop/schema';

/** The ILIKE pattern of a non-empty search: a substring in which LIKE wildcards match themselves. */
export function workshopContainsPattern(search: string): string {
  return `%${search.replace(/[\\%_]/gu, '\\$&')}%`;
}

type TimestampColumn = AnyPgColumn<{ data: Date }>;

/**
 * A timestamp at the millisecond precision a JavaScript Date and an API cursor
 * keep. PostgreSQL stores microseconds, so a column compared with either must
 * be truncated first. An expression names the column whose decoder it reads with.
 */
export function timestampMilliseconds(column: TimestampColumn): SQL<Date>;
export function timestampMilliseconds(expression: SQL, decodedAs: TimestampColumn): SQL<Date>;
export function timestampMilliseconds(
  value: TimestampColumn | SQL,
  decodedAs: TimestampColumn = value as TimestampColumn,
): SQL<Date> {
  return sql<Date>`date_trunc('milliseconds', ${value})`.mapWith(decodedAs);
}

/** A timestamp as UTC text with its microseconds, for a cursor that must not lose them. */
export function utcMicrosecondText(timestamp: SQLWrapper): SQL<string> {
  return sql<string>`to_char(${timestamp} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
}

/**
 * An `updated_at` that always moves forward, so a compare-and-set token changes
 * even when two writes share a timestamp. `now` is the caller's clock.
 */
export function advancedTimestamp(
  column: TimestampColumn,
  now: Date | SQL = sql`statement_timestamp()`,
): SQL<Date> {
  return sql<Date>`greatest(${now}, ${column} + interval '1 microsecond')`;
}

/** Orders release versions as SemVer does: they are canonical X.Y.Z, so numeric arrays compare alike. */
export function releaseVersionOrder(version: AnyPgColumn): SQL {
  return sql`string_to_array(${version}, '.')::numeric[]`;
}

/** One database state for a read that takes several queries. */
export const WORKSHOP_READ_SNAPSHOT = Object.freeze({
  isolationLevel: 'repeatable read',
  accessMode: 'read only',
} as const);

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
