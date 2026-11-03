import { Pool, type PoolClient } from 'pg';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { z } from 'zod';

import {
  loadWorkshopPostgresConfiguration,
} from './drizzle-config';
import {
  assertWorkshopMigrationTargetSafe,
  workshopMigrationJournalSql,
  workshopTargetIdentitySchema,
  workshopTargetIdentitySql,
} from '@daoyuan/database/tooling/workshop/migration-plumbing';
import { withPostgresPoolClient } from '@daoyuan/database/tooling/workshop/postgres-pool-session';
import {
  formatWorkshopRebaselineFailure,
  projectWorkshopRebaselineError,
} from './rebaseline-errors';

export type WorkshopRemoteDatabaseTarget = 'preview' | 'production';

type WorkshopRemoteDatabaseQueryResult = Readonly<{
  rows: readonly unknown[];
}>;

export type WorkshopRemoteDatabasePreflightSession = Readonly<{
  query: (
    text: string,
    values?: readonly unknown[],
  ) => Promise<WorkshopRemoteDatabaseQueryResult>;
}>;

const decimalSchema = z.string().regex(/^(0|[1-9][0-9]*)$/u);
const databaseIdentifierSchema = workshopTargetIdentitySchema.shape
  .currentDatabase;
const providerProjectIdSchema = z.string()
  .min(1)
  .max(255)
  .regex(/^[A-Za-z0-9_-]+$/u).nullable();
const tableNameSchema = z.string().regex(/^workshop_[a-z0-9_]+$/u);

const identityRowSchema = workshopTargetIdentitySchema;

const stateRowSchema = z.object({
  journalExists: z.boolean(),
  workshopTableCount: decimalSchema,
  workshopObjectCount: decimalSchema,
}).strict();

const journalRowSchema = z.object({
  id: decimalSchema,
  hash: z.string().regex(/^[0-9a-f]{64}$/u),
  createdAt: decimalSchema,
}).strict();

const tableRowSchema = z.object({ tableName: tableNameSchema }).strict();
const countRowSchema = z.object({ count: decimalSchema }).strict();
const statusRowSchema = z.object({
  status: z.string().min(1).max(64),
  count: decimalSchema,
}).strict();
const activityRowSchema = z.object({
  otherClientConnections: decimalSchema,
  nonIdleClientConnections: decimalSchema,
  openTransactions: decimalSchema,
  unobservableClientConnections: decimalSchema,
}).strict();

const identitySql = workshopTargetIdentitySql;

const stateSql = `
SELECT
  to_regclass('drizzle.__workshop_migrations') IS NOT NULL AS "journalExists",
  (
    SELECT count(*)::text
    FROM pg_catalog.pg_class AS relation
    INNER JOIN pg_catalog.pg_namespace AS namespace
      ON namespace.oid = relation.relnamespace
    WHERE namespace.nspname = 'public'
      AND relation.relkind IN ('r', 'p')
      AND relation.relname LIKE 'workshop\\_%' ESCAPE '\\'
  ) AS "workshopTableCount",
  (
    SELECT count(*)::text
    FROM (
      SELECT relation.oid
      FROM pg_catalog.pg_class AS relation
      INNER JOIN pg_catalog.pg_namespace AS namespace
        ON namespace.oid = relation.relnamespace
      WHERE namespace.nspname = 'public'
        AND relation.relname LIKE 'workshop\\_%' ESCAPE '\\'
      UNION ALL
      SELECT function.oid
      FROM pg_catalog.pg_proc AS function
      INNER JOIN pg_catalog.pg_namespace AS namespace
        ON namespace.oid = function.pronamespace
      WHERE namespace.nspname = 'public'
        AND function.proname LIKE 'workshop\\_%' ESCAPE '\\'
      UNION ALL
      SELECT type.oid
      FROM pg_catalog.pg_type AS type
      INNER JOIN pg_catalog.pg_namespace AS namespace
        ON namespace.oid = type.typnamespace
      WHERE namespace.nspname = 'public'
        AND type.typname LIKE 'workshop\\_%' ESCAPE '\\'
    ) AS workshop_objects
  ) AS "workshopObjectCount"
`;

const journalSql = workshopMigrationJournalSql;

const tableCatalogSql = `
SELECT relation.relname AS "tableName"
FROM pg_catalog.pg_class AS relation
INNER JOIN pg_catalog.pg_namespace AS namespace
  ON namespace.oid = relation.relnamespace
WHERE namespace.nspname = 'public'
  AND relation.relkind IN ('r', 'p')
  AND relation.relname LIKE 'workshop\\_%' ESCAPE '\\'
ORDER BY relation.relname
`;

const activitySql = `
SELECT
  count(*)::text AS "otherClientConnections",
  count(*) FILTER (WHERE state <> 'idle')::text AS "nonIdleClientConnections",
  count(*) FILTER (WHERE xact_start IS NOT NULL)::text AS "openTransactions",
  count(*) FILTER (WHERE state IS NULL)::text AS "unobservableClientConnections"
FROM pg_catalog.pg_stat_activity
WHERE datname = current_database()
  AND pid <> pg_backend_pid()
  AND (backend_type = 'client backend' OR backend_type IS NULL)
`;

const statusTables = Object.freeze([
  'workshop_release_publications',
  'workshop_publication_attempts',
  'workshop_registry_publication_requests',
  'workshop_validation_runs',
  'workshop_blob_cleanup_batches',
  'workshop_blob_cleanup_items',
  'workshop_blob_cleanup_runs',
] as const);

function parseSingleRow<Schema extends z.ZodType>(
  schema: Schema,
  result: WorkshopRemoteDatabaseQueryResult,
): z.output<Schema> {
  if (result.rows.length !== 1) {
    throw new Error('WORKSHOP_REMOTE_PREFLIGHT_INVALID_RESULT');
  }
  return schema.parse(result.rows[0]);
}

function quoteCatalogIdentifier(identifier: string): string {
  return `"${tableNameSchema.parse(identifier)}"`;
}

export type WorkshopRemoteDatabasePreflightEvidence = Readonly<{
  schemaVersion: 2;
  data: Readonly<{
    target: WorkshopRemoteDatabaseTarget;
    providerProjectId: string | null;
    roleName: string;
    observedAt: string;
    databaseName: string;
    serverVersion: string;
    serverVersionNum: string;
    currentSchema: string;
    journal: Readonly<{
      exists: boolean;
      entryCount: number;
      waterline: Readonly<{
        id: string;
        hash: string;
        createdAt: string;
      }> | null;
    }>;
    catalog: Readonly<{
      workshopTableCount: number;
      workshopObjectCount: number;
      publicAclEntryCount: number;
      defaultAclEntryCount: number;
    }>;
    privileges: Readonly<{
      publicUsage: boolean;
      publicCreate: boolean;
      databaseCreate: boolean;
      currentRoleOwnsDatabase: boolean;
    }>;
    activity: Readonly<{
      otherClientConnections: number;
      nonIdleClientConnections: number;
      openTransactions: number;
      unobservableClientConnections: number;
    }>;
    rowCounts: readonly Readonly<{ table: string; count: string }>[];
    statusCounts: readonly Readonly<{
      table: string;
      statuses: readonly Readonly<{ status: string; count: string }>[];
    }>[];
  }>;
}>;

function safeCount(value: string): number {
  const count = Number(decimalSchema.parse(value));
  if (!Number.isSafeInteger(count)) {
    throw new Error('WORKSHOP_REMOTE_PREFLIGHT_INVALID_RESULT');
  }
  return count;
}

export async function readWorkshopRemoteDatabasePreflight(
  session: WorkshopRemoteDatabasePreflightSession,
  input: Readonly<{
    target: WorkshopRemoteDatabaseTarget;
    expectedDatabaseName: string;
    providerProjectId?: string | null;
    requiredAccess?: 'read-only' | 'read-write';
    expectedRole?: string;
  }>,
): Promise<WorkshopRemoteDatabasePreflightEvidence> {
  const expectedDatabaseName = databaseIdentifierSchema.parse(
    input.expectedDatabaseName,
  );
  const providerProjectId = providerProjectIdSchema.parse(input.providerProjectId ?? null);
  const identity = parseSingleRow(identityRowSchema, await session.query(identitySql));
  const state = parseSingleRow(stateRowSchema, await session.query(stateSql));

  try {
    assertWorkshopMigrationTargetSafe(
      identity,
      expectedDatabaseName,
      input.requiredAccess,
      input.expectedRole,
    );
  } catch (error) {
    throw new Error('WORKSHOP_REMOTE_PREFLIGHT_TARGET_MISMATCH', {
      cause: error,
    });
  }

  const journalRows = state.journalExists
    ? (await session.query(journalSql)).rows.map((row) => journalRowSchema.parse(row))
    : [];
  const tableRows = (await session.query(tableCatalogSql)).rows
    .map((row) => tableRowSchema.parse(row));
  if (safeCount(state.workshopTableCount) !== tableRows.length) {
    throw new Error('WORKSHOP_REMOTE_PREFLIGHT_INVALID_RESULT');
  }

  const rowCounts = [];
  const statusCounts = [];
  const tableNames = new Set(tableRows.map(({ tableName }) => tableName));
  for (const { tableName } of tableRows) {
    const count = parseSingleRow(
      countRowSchema,
      await session.query(
        `SELECT count(*)::text AS "count" FROM public.${
          quoteCatalogIdentifier(tableName)
        }`,
      ),
    );
    rowCounts.push(Object.freeze({ table: tableName, count: count.count }));
  }
  for (const tableName of statusTables) {
    if (!tableNames.has(tableName)) continue;
    const statuses = (await session.query(
      `SELECT status::text AS "status", count(*)::text AS "count"
       FROM public.${quoteCatalogIdentifier(tableName)}
       GROUP BY status
       ORDER BY status`,
    )).rows.map((row) => statusRowSchema.parse(row));
    statusCounts.push(Object.freeze({
      table: tableName,
      statuses: Object.freeze(statuses.map((status) => Object.freeze(status))),
    }));
  }
  const activity = parseSingleRow(
    activityRowSchema,
    await session.query(activitySql),
  );
  const waterline = journalRows.at(-1);

  return Object.freeze({
    schemaVersion: 2,
    data: Object.freeze({
      target: input.target,
      providerProjectId,
      roleName: identity.currentRole,
      observedAt: identity.observedAt,
      databaseName: identity.currentDatabase,
      serverVersion: identity.serverVersion,
      serverVersionNum: identity.serverVersionNum,
      currentSchema: identity.currentSchema,
      journal: Object.freeze({
        exists: state.journalExists,
        entryCount: journalRows.length,
        waterline: waterline === undefined
          ? null
          : Object.freeze({
              id: waterline.id,
              hash: waterline.hash,
              createdAt: waterline.createdAt,
            }),
      }),
      catalog: Object.freeze({
        workshopTableCount: tableRows.length,
        workshopObjectCount: safeCount(state.workshopObjectCount),
        publicAclEntryCount: safeCount(identity.publicAclEntryCount),
        defaultAclEntryCount: safeCount(identity.defaultAclEntryCount),
      }),
      privileges: Object.freeze({
        publicUsage: identity.hasPublicUsage,
        publicCreate: identity.hasPublicCreate,
        databaseCreate: identity.hasDatabaseCreate,
        currentRoleOwnsDatabase: identity.currentRoleOwnsDatabase,
      }),
      activity: Object.freeze({
        otherClientConnections: safeCount(activity.otherClientConnections),
        nonIdleClientConnections: safeCount(activity.nonIdleClientConnections),
        openTransactions: safeCount(activity.openTransactions),
        unobservableClientConnections: safeCount(activity.unobservableClientConnections),
      }),
      rowCounts: Object.freeze(rowCounts),
      statusCounts: Object.freeze(statusCounts),
    }),
  });
}

function parseTarget(value: string | undefined): WorkshopRemoteDatabaseTarget {
  if (value === 'preview' || value === 'production') return value;
  throw new Error('WORKSHOP_REMOTE_PREFLIGHT_TARGET_INVALID');
}

function adaptPoolClient(
  client: PoolClient,
): WorkshopRemoteDatabasePreflightSession {
  return Object.freeze({
    query: async (text, values) => {
      const result = await client.query(
        text,
        values === undefined ? undefined : [...values],
      );
      return Object.freeze({ rows: result.rows as readonly unknown[] });
    },
  });
}

type WorkshopRemoteDatabaseConnection = ReturnType<typeof loadWorkshopPostgresConfiguration>;

/** Reads preflight evidence in one read-only transaction. */
export async function runWorkshopRemoteDatabasePreflight(
  target: WorkshopRemoteDatabaseTarget,
  connection: WorkshopRemoteDatabaseConnection,
) {
  const pool = new Pool({
    connectionString: connection.connectionString,
    max: 1,
    connectionTimeoutMillis: 15_000,
    idleTimeoutMillis: 5_000,
    query_timeout: 30_000,
    statement_timeout: 30_000,
    lock_timeout: 5_000,
    idle_in_transaction_session_timeout: 30_000,
    application_name: `daoyuan-workshop-preflight-${target}`,
  });
  return withPostgresPoolClient(
    pool,
    async (client: PoolClient) => {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const result = await readWorkshopRemoteDatabasePreflight(adaptPoolClient(client), {
        target,
        expectedDatabaseName: connection.identity.database,
        expectedRole: connection.identity.role,
        providerProjectId: connection.providerProjectId,
        requiredAccess: 'read-only',
      });
      await client.query('COMMIT');
      return { ...result, data: { ...result.data, connectionTarget: connection.identity } };
    },
  );
}

/** A failure description that never quotes driver messages, SQL values or hosts. */
export function formatWorkshopRemotePreflightFailure(error: unknown): string {
  return `Workshop remote database preflight failed: ${formatWorkshopRebaselineFailure(projectWorkshopRebaselineError(error, {
    fallbackCode: 'REMOTE_PREFLIGHT_FAILED',
    schemaCode: 'REMOTE_PREFLIGHT_RESULT_INVALID',
  }))}.`;
}

async function main(): Promise<void> {
  const target = parseTarget(process.argv[2]);
  try {
    const evidence = await runWorkshopRemoteDatabasePreflight(target, loadWorkshopPostgresConfiguration(target));
    process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`${formatWorkshopRemotePreflightFailure(error)}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch((error: unknown) => {
    const failure = projectWorkshopRebaselineError(error, {
      fallbackCode: 'REMOTE_PREFLIGHT_CLEANUP_FAILED',
    });
    process.stderr.write(
      `Workshop remote database preflight cleanup failed: ${
        formatWorkshopRebaselineFailure(failure)
      }.\n`,
    );
    process.exitCode = 1;
  });
}
