import { z } from 'zod';

import type { Target } from '@daoyuan/cli/target';
import type { WorkshopPostgresConfiguration } from './drizzle-config';
import {
  assertWorkshopMigrationTargetSafe,
  postgresDecimalSchema,
  workshopMigrationJournalSql,
  workshopTargetIdentitySchema,
  workshopTargetIdentitySql,
} from '@daoyuan/database/tooling/workshop/migration-plumbing';
import type { WorkshopMigrationSession } from '@daoyuan/database/tooling/workshop/safe-migration-runner';
import { providerProjectIdSchema, readWorkshopDatabaseEvidence, type WorkshopDatabaseProbe } from './admin-session';
import {
  formatWorkshopRebaselineFailure,
  projectWorkshopRebaselineError,
} from './rebaseline-errors';

const databaseIdentifierSchema = workshopTargetIdentitySchema.shape.currentDatabase;
const tableNameSchema = z.string().regex(/^workshop_[a-z0-9_]+$/u);

const stateRowSchema = z.object({
  journalExists: z.boolean(),
  workshopTableCount: postgresDecimalSchema,
  workshopObjectCount: postgresDecimalSchema,
}).strict();

const journalRowSchema = z.object({
  id: postgresDecimalSchema,
  hash: z.string().regex(/^[0-9a-f]{64}$/u),
  createdAt: postgresDecimalSchema,
}).strict();

const tableRowSchema = z.object({ tableName: tableNameSchema }).strict();
const countRowSchema = z.object({ count: postgresDecimalSchema }).strict();
const statusRowSchema = z.object({
  status: z.string().min(1).max(64),
  count: postgresDecimalSchema,
}).strict();
const activityRowSchema = z.object({
  otherClientConnections: postgresDecimalSchema,
  nonIdleClientConnections: postgresDecimalSchema,
  openTransactions: postgresDecimalSchema,
  unobservableClientConnections: postgresDecimalSchema,
}).strict();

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
  'workshop_script_review_attempts',
] as const);

function parseSingleRow<Schema extends z.ZodType>(
  schema: Schema,
  result: Readonly<{ rows: readonly unknown[] }>,
): z.output<Schema> {
  if (result.rows.length !== 1) {
    throw new Error('WORKSHOP_REMOTE_PREFLIGHT_INVALID_RESULT');
  }
  return schema.parse(result.rows[0]);
}

function quoteCatalogIdentifier(identifier: string): string {
  return `"${tableNameSchema.parse(identifier)}"`;
}

function safeCount(value: string): number {
  const count = Number(value);
  if (!Number.isSafeInteger(count)) {
    throw new Error('WORKSHOP_REMOTE_PREFLIGHT_INVALID_RESULT');
  }
  return count;
}

export async function readWorkshopRemoteDatabasePreflight(
  session: WorkshopMigrationSession,
  input: WorkshopDatabaseProbe,
) {
  const expectedDatabaseName = databaseIdentifierSchema.parse(
    input.expectedDatabaseName,
  );
  const providerProjectId = providerProjectIdSchema.parse(input.providerProjectId ?? null);
  const identity = parseSingleRow(
    workshopTargetIdentitySchema,
    await session.query(workshopTargetIdentitySql),
  );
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
    ? (await session.query(workshopMigrationJournalSql)).rows.map((row) => journalRowSchema.parse(row))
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
    schemaVersion: 2 as const,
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
        waterline: waterline === undefined ? null : Object.freeze(waterline),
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

export function runWorkshopRemoteDatabasePreflight(
  target: Target,
  connection: WorkshopPostgresConfiguration,
) {
  return readWorkshopDatabaseEvidence('preflight', target, connection, readWorkshopRemoteDatabasePreflight);
}

/** A failure description that never quotes driver messages, SQL values or hosts. */
export function formatWorkshopRemotePreflightFailure(error: unknown): string {
  return `Workshop remote database preflight failed: ${formatWorkshopRebaselineFailure(projectWorkshopRebaselineError(error, {
    fallbackCode: 'REMOTE_PREFLIGHT_FAILED',
    schemaCode: 'REMOTE_PREFLIGHT_RESULT_INVALID',
  }))}.`;
}
