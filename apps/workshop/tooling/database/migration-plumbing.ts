import { createHash } from 'node:crypto';

import { z } from 'zod';

import {
  queryPostgres17JsonRows,
  workshopPostgres17ServerVersionNumber,
} from './local-postgres17';
import {
  type WorkshopCatalog,
  workshopCatalogQueries,
} from '../testing/database-catalog';

/**
 * Shared plumbing for the Workshop migration safety suite. One copy of each
 * identity/journal SQL text, guard, journal matcher, and PG17 helper is
 * consumed by the local runner, the remote preflight/catalog verifiers, and
 * the PostgreSQL 17 verifiers so the layers cannot drift apart.
 */

const databaseIdentifierSchema = z.string()
  .min(1)
  .max(63)
  .refine((value) => !value.includes('\0'));
const decimalSchema = z.string().regex(/^(0|[1-9][0-9]*)$/u);

export const workshopTargetIdentitySql = `
SELECT
  to_char(
    clock_timestamp() at time zone 'UTC',
    'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
  ) AS "observedAt",
  current_setting('server_version') AS "serverVersion",
  current_setting('server_version_num') AS "serverVersionNum",
  current_database() AS "currentDatabase",
  current_user AS "currentRole",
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

export const workshopTargetIdentitySchema = z.object({
  observedAt: z.iso.datetime(),
  serverVersion: z.string().min(1).max(255),
  serverVersionNum: z.string().regex(/^[0-9]+$/u),
  currentDatabase: databaseIdentifierSchema,
  currentRole: databaseIdentifierSchema,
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

export type WorkshopTargetIdentity = z.infer<typeof workshopTargetIdentitySchema>;

/**
 * Core target gate shared by the local runner and both remote verifiers:
 * PostgreSQL 17 major, public search path, exact database identity, and
 * primary write capability. Callers keep their own error wrapping and any
 * additional privilege gates. The predicate narrows the schema to `public`
 * for callers that emit it into evidence.
 */
export function assertWorkshopMigrationTargetSafe<
  Identity extends Readonly<{
    serverVersionNum: string | number;
    currentSchema: string | null;
    currentDatabase: string;
    currentRole?: string;
    inRecovery: boolean;
    transactionReadOnly: 'on' | 'off';
  }>,
>(
  identity: Identity,
  expectedDatabaseName: string,
  requiredAccess: 'read-only' | 'read-write' = 'read-write',
  expectedRole?: string,
): asserts identity is Identity & { currentSchema: 'public' } {
  const serverVersionNum = Number(identity.serverVersionNum);
  const safe = Number.isSafeInteger(serverVersionNum)
    && serverVersionNum >= 170_000
    && serverVersionNum < 180_000
    && identity.currentSchema === 'public'
    && identity.currentDatabase === expectedDatabaseName
    && (expectedRole === undefined || identity.currentRole === expectedRole)
    && !identity.inRecovery
    && identity.transactionReadOnly === (
      requiredAccess === 'read-only' ? 'on' : 'off'
    );
  if (!safe) {
    throw new Error(
      'Workshop migration target identity, PostgreSQL major, schema, or write capability differs',
    );
  }
}

export const workshopMigrationJournalSql = `
SELECT
  migration.id::text AS "id",
  migration.hash,
  migration.created_at::text AS "createdAt"
FROM drizzle.__workshop_migrations AS migration
ORDER BY migration.id ASC
`;

export const workshopMigrationJournalDdl = `
CREATE TABLE IF NOT EXISTS drizzle.__workshop_migrations (
  id serial PRIMARY KEY,
  hash text NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
  created_at bigint NOT NULL UNIQUE
)
`;

export type RecordedMigrationJournalRow = Readonly<{
  hash: string;
  createdAt: string;
}>;

export type FullRecordedMigrationJournalRow = RecordedMigrationJournalRow & Readonly<{
  id: string;
}>;

/**
 * Stable fingerprint for the complete database journal. Callers validate the
 * rows before reaching this function; the serialization is ordered compact
 * JSON over id, hash, and createdAt, encoded as UTF-8 and hashed with SHA-256.
 */
export function fingerprintRecordedMigrationJournal(
  rows: readonly FullRecordedMigrationJournalRow[],
): string {
  const serialized = JSON.stringify(rows.map(({ id, hash, createdAt }) => ({
    id,
    hash,
    createdAt,
  })));
  return createHash('sha256').update(serialized, 'utf8').digest('hex');
}

export function assertRecordedMigrationJournalExactMatch(
  actual: readonly RecordedMigrationJournalRow[],
  expected: readonly RecordedMigrationJournalRow[],
  detail: string,
): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `Workshop migration journal is not an exact plan match${detail ? `: ${detail}` : ''}`,
    );
  }
}

const postgres17ServerVersionSchema = z.object({
  current_schema: z.literal('public'),
  search_path: z.string().min(1),
  server_version: z.string(),
  server_version_num: z.number().int(),
}).strict();

export type Postgres17ServerVersion = z.infer<typeof postgres17ServerVersionSchema>;

export async function readPostgres17ServerVersion(
  containerId: string,
): Promise<Postgres17ServerVersion> {
  const rows = await queryPostgres17JsonRows(
    containerId,
    'postgres',
    `
select
  current_schema() as current_schema,
  current_setting('search_path') as search_path,
  current_setting('server_version') as server_version,
  current_setting('server_version_num')::int as server_version_num
`,
    'PostgreSQL server version query',
  );
  if (rows.length !== 1) {
    throw new Error(`PostgreSQL version query returned ${rows.length} rows`);
  }
  const version = postgres17ServerVersionSchema.parse(rows[0]);
  if (
    version.server_version_num
    !== workshopPostgres17ServerVersionNumber
  ) {
    throw new Error(
      `PostgreSQL server_version_num is ${version.server_version_num}, expected ${workshopPostgres17ServerVersionNumber}`,
    );
  }
  return version;
}

export async function readPostgres17WorkshopCatalog(
  containerId: string,
  database: string,
): Promise<WorkshopCatalog> {
  const readCategory = async (
    category: keyof typeof workshopCatalogQueries,
  ): Promise<readonly string[]> => {
    const rows = await queryPostgres17JsonRows(
      containerId,
      database,
      workshopCatalogQueries[category],
      `${database} ${category} catalog query`,
    );
    return rows.map((row) => JSON.stringify(row));
  };
  const [
    namespace,
    enums,
    sequences,
    tables,
    columns,
    constraints,
    indexes,
    functions,
    triggers,
    defaultPrivileges,
  ] = await Promise.all([
    readCategory('namespace'),
    readCategory('enums'),
    readCategory('sequences'),
    readCategory('tables'),
    readCategory('columns'),
    readCategory('constraints'),
    readCategory('indexes'),
    readCategory('functions'),
    readCategory('triggers'),
    readCategory('defaultPrivileges'),
  ]);
  return {
    namespace,
    enums,
    sequences,
    tables,
    columns,
    constraints,
    indexes,
    functions,
    triggers,
    defaultPrivileges,
  };
}

export type Postgres17MigrationApplyInput = Readonly<{
  migrationSchema: string;
  migrationTable: string;
  statements: readonly string[];
  hash: string;
  createdAt: string;
  timeouts: Readonly<{
    statement: string;
    transaction: string;
  }>;
}>;

/**
 * psql script for one migration, applied inside a single transaction with
 * local search path and statement/transaction timeouts. The safe-migration
 * runner drives the same plan through node-postgres instead; this builder is
 * for the docker-exec psql channel used by the PostgreSQL 17 verifiers.
 */
export function buildPostgres17MigrationApplyScript(
  input: Postgres17MigrationApplyInput,
): string {
  return [
    'begin;',
    'set local search_path to public, pg_catalog, pg_temp;',
    "set local lock_timeout = '5s';",
    `set local statement_timeout = '${input.timeouts.statement}';`,
    "set local idle_in_transaction_session_timeout = '30s';",
    `set local transaction_timeout = '${input.timeouts.transaction}';`,
    `create schema if not exists ${input.migrationSchema};`,
    `create table if not exists ${input.migrationSchema}.${input.migrationTable} (
  id serial primary key,
  hash text not null check (hash ~ '^[0-9a-f]{64}$'),
  created_at bigint not null unique
);`,
    ...input.statements,
    `insert into ${input.migrationSchema}.${input.migrationTable} (hash, created_at)
values ('${input.hash}', ${input.createdAt});`,
    'commit;',
  ].join('\n');
}

export const postgres17RelationNotNullConstraintSql = `
select count(*)::int as count
from pg_constraint constraint_row
join pg_class relation on relation.oid = constraint_row.conrelid
join pg_namespace namespace on namespace.oid = relation.relnamespace
where namespace.nspname = 'public'
  and relation.relname like 'workshop_%'
  and constraint_row.contype = 'n'
`;
