import { neonConfig, Pool, type PoolClient } from '@neondatabase/serverless';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { z } from 'zod';
import WebSocket from 'ws';

import {
  loadWorkshopMigrationConnection,
  type WorkshopMigrationEnvironmentVariable,
} from './drizzle-config';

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

const targetConfiguration = Object.freeze({
  preview: Object.freeze({
    connectionVariable: 'STORAGE_PREVIEW_DATABASE_URL_UNPOOLED',
    projectVariable: 'STORAGE_PREVIEW_NEON_PROJECT_ID',
  }),
  production: Object.freeze({
    connectionVariable: 'STORAGE_PROD_DATABASE_URL_UNPOOLED',
    projectVariable: 'STORAGE_PROD_NEON_PROJECT_ID',
  }),
} satisfies Readonly<Record<
  WorkshopRemoteDatabaseTarget,
  Readonly<{
    connectionVariable: WorkshopMigrationEnvironmentVariable;
    projectVariable: string;
  }>
>>);

const decimalSchema = z.string().regex(/^(0|[1-9][0-9]*)$/u);
const databaseIdentifierSchema = z.string()
  .min(1)
  .max(63)
  .refine((value) => !value.includes('\0'));
const providerProjectIdSchema = z.string()
  .min(1)
  .max(255)
  .regex(/^[A-Za-z0-9_-]+$/u);
const tableNameSchema = z.string().regex(/^workshop_[a-z0-9_]+$/u);

const identityRowSchema = z.object({
  observedAt: z.iso.datetime(),
  serverVersion: z.string().min(1).max(255),
  serverVersionNum: z.string().regex(/^[0-9]+$/u),
  currentDatabase: databaseIdentifierSchema,
  currentSchema: z.string().nullable(),
  inRecovery: z.boolean(),
  transactionReadOnly: z.enum(['on', 'off']),
  hasPublicUsage: z.boolean(),
  hasPublicCreate: z.boolean(),
  hasDatabaseCreate: z.boolean(),
  currentRoleOwnsDatabase: z.boolean(),
  publicAclEntryCount: decimalSchema,
  defaultAclEntryCount: decimalSchema,
}).strict();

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
}).strict();

const identitySql = `
SELECT
  to_char(
    clock_timestamp() at time zone 'UTC',
    'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
  ) AS "observedAt",
  current_setting('server_version') AS "serverVersion",
  current_setting('server_version_num') AS "serverVersionNum",
  current_database() AS "currentDatabase",
  current_schema() AS "currentSchema",
  pg_is_in_recovery() AS "inRecovery",
  current_setting('transaction_read_only') AS "transactionReadOnly",
  has_schema_privilege(current_user, 'public', 'USAGE') AS "hasPublicUsage",
  has_schema_privilege(current_user, 'public', 'CREATE') AS "hasPublicCreate",
  has_database_privilege(current_user, current_database(), 'CREATE')
    AS "hasDatabaseCreate",
  database.datdba = (
    SELECT role.oid
    FROM pg_catalog.pg_roles AS role
    WHERE role.rolname = current_user
  ) AS "currentRoleOwnsDatabase",
  coalesce(cardinality(namespace.nspacl), 0)::text AS "publicAclEntryCount",
  (
    SELECT count(*)::text
    FROM pg_catalog.pg_default_acl AS default_acl
    WHERE default_acl.defaclrole = database.datdba
  ) AS "defaultAclEntryCount"
FROM pg_catalog.pg_database AS database
INNER JOIN pg_catalog.pg_namespace AS namespace
  ON namespace.nspname = 'public'
WHERE database.datname = current_database()
`;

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

const journalSql = `
SELECT
  migration.id::text AS "id",
  migration.hash,
  migration.created_at::text AS "createdAt"
FROM drizzle.__workshop_migrations AS migration
ORDER BY migration.id ASC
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
  count(*) FILTER (WHERE xact_start IS NOT NULL)::text AS "openTransactions"
FROM pg_catalog.pg_stat_activity
WHERE datname = current_database()
  AND pid <> pg_backend_pid()
  AND backend_type = 'client backend'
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
  schemaVersion: 1;
  data: Readonly<{
    target: WorkshopRemoteDatabaseTarget;
    providerProjectId: string;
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
    providerProjectId: string;
  }>,
): Promise<WorkshopRemoteDatabasePreflightEvidence> {
  const expectedDatabaseName = databaseIdentifierSchema.parse(
    input.expectedDatabaseName,
  );
  const providerProjectId = providerProjectIdSchema.parse(input.providerProjectId);
  const identity = parseSingleRow(identityRowSchema, await session.query(identitySql));
  const state = parseSingleRow(stateRowSchema, await session.query(stateSql));

  if (
    identity.currentDatabase !== expectedDatabaseName
    || identity.currentSchema !== 'public'
    || identity.inRecovery
    || identity.transactionReadOnly !== 'off'
  ) {
    throw new Error('WORKSHOP_REMOTE_PREFLIGHT_TARGET_MISMATCH');
  }
  const serverVersionNum = Number(identity.serverVersionNum);
  if (
    !Number.isSafeInteger(serverVersionNum)
    || serverVersionNum < 170_000
    || serverVersionNum >= 180_000
  ) {
    throw new Error('WORKSHOP_REMOTE_PREFLIGHT_TARGET_MISMATCH');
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
    schemaVersion: 1,
    data: Object.freeze({
      target: input.target,
      providerProjectId,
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

async function main(): Promise<void> {
  const target = parseTarget(process.argv[2]);
  const config = targetConfiguration[target];
  const connection = loadWorkshopMigrationConnection(config.connectionVariable);
  const providerProjectId = providerProjectIdSchema.parse(
    process.env[config.projectVariable],
  );

  neonConfig.webSocketConstructor = WebSocket;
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
  let client: PoolClient | undefined;
  let failed = false;
  try {
    client = await pool.connect();
    const evidence = await readWorkshopRemoteDatabasePreflight(
      adaptPoolClient(client),
      {
        target,
        expectedDatabaseName: connection.databaseName,
        providerProjectId,
      },
    );
    process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
  } catch {
    failed = true;
    process.stderr.write('Workshop remote database preflight failed.\n');
    process.exitCode = 1;
  } finally {
    client?.release(failed);
    await pool.end();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch(() => {
    process.stderr.write('Workshop remote database preflight cleanup failed.\n');
    process.exitCode = 1;
  });
}
