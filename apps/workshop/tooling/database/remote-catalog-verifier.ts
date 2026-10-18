import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { neonConfig, Pool, type PoolClient } from '@neondatabase/serverless';
import { z } from 'zod';
import WebSocket from 'ws';

import {
  compareWorkshopCatalogManifests,
  createWorkshopCatalogManifest,
  normalizeWorkshopCatalogRuntimeOwnership,
  readWorkshopCatalog,
  summarizeWorkshopCatalog,
  type WorkshopCatalogQueryPort,
} from '../testing/database-catalog';
import {
  freezeWorkshopMigrationLineage,
  verifyPGliteCurrentLineage,
  verifyWorkshopCatalogPolicy,
} from './current-lineage-verifier';
import {
  loadWorkshopMigrationConnection,
  type WorkshopMigrationEnvironmentVariable,
} from './drizzle-config';
import {
  reconcileWorkshopMigrationJournal,
} from './migration-contract';

type RemoteCatalogTarget = 'preview' | 'production';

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
  RemoteCatalogTarget,
  Readonly<{
    connectionVariable: WorkshopMigrationEnvironmentVariable;
    projectVariable: string;
  }>
>>);

const providerProjectIdSchema = z.string()
  .min(1)
  .max(255)
  .regex(/^[A-Za-z0-9_-]+$/u);
const identitySchema = z.object({
  databaseName: z.string().min(1).max(63),
  serverVersionNum: z.number().int(),
  currentSchema: z.string().nullable(),
  inRecovery: z.boolean(),
  transactionReadOnly: z.enum(['on', 'off']),
}).strict();
const journalStateSchema = z.object({ exists: z.boolean() }).strict();
const journalRowSchema = z.object({
  id: z.string().regex(/^[1-9][0-9]*$/u),
  hash: z.string().regex(/^[0-9a-f]{64}$/u),
  createdAt: z.string().regex(/^[1-9][0-9]*$/u),
}).strict();
const ownershipPolicySchema = z.object({
  databaseOwnedByCurrentRole: z.boolean(),
  namespaceOwnedByCurrentRole: z.boolean(),
  namespaceOwnedByDatabaseOwner: z.boolean(),
  foreignOwnerCount: z.number().int().nonnegative(),
  publicWorkshopGrantCount: z.number().int().nonnegative(),
  foreignWorkshopGrantCount: z.number().int().nonnegative(),
  defaultPrivilegeCount: z.number().int().nonnegative(),
  invalidConstraintCount: z.number().int().nonnegative(),
  invalidIndexCount: z.number().int().nonnegative(),
  disabledTriggerCount: z.number().int().nonnegative(),
}).strict();

export type RemoteCatalogSession = Readonly<{
  query: (
    text: string,
    values?: readonly unknown[],
  ) => Promise<Readonly<{ rows: readonly unknown[] }>>;
}>;

const identitySql = `
SELECT
  current_database() AS "databaseName",
  current_setting('server_version_num')::int AS "serverVersionNum",
  current_schema() AS "currentSchema",
  pg_is_in_recovery() AS "inRecovery",
  current_setting('transaction_read_only') AS "transactionReadOnly"
`;

const journalStateSql = `
SELECT to_regclass('drizzle.__workshop_migrations') IS NOT NULL AS "exists"
`;

const journalSql = `
SELECT
  migration.id::text AS "id",
  migration.hash,
  migration.created_at::text AS "createdAt"
FROM drizzle.__workshop_migrations AS migration
ORDER BY migration.id ASC
`;

const ownershipPolicySql = `
WITH owned_objects AS (
  SELECT relation.relowner AS owner
  FROM pg_catalog.pg_class AS relation
  INNER JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = relation.relnamespace
  WHERE namespace.nspname = 'public'
    AND relation.relname LIKE 'workshop\\_%' ESCAPE '\\'
  UNION ALL
  SELECT function.proowner
  FROM pg_catalog.pg_proc AS function
  INNER JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = function.pronamespace
  WHERE namespace.nspname = 'public'
    AND function.proname LIKE 'workshop\\_%' ESCAPE '\\'
  UNION ALL
  SELECT type.typowner
  FROM pg_catalog.pg_type AS type
  INNER JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = type.typnamespace
  WHERE namespace.nspname = 'public'
    AND type.typname LIKE 'workshop\\_%' ESCAPE '\\'
),
object_grants AS (
  SELECT relation.relowner AS owner, grant_row.grantee
  FROM pg_catalog.pg_class AS relation
  INNER JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = relation.relnamespace
  CROSS JOIN LATERAL aclexplode(relation.relacl) AS grant_row
  WHERE namespace.nspname = 'public'
    AND relation.relname LIKE 'workshop\\_%' ESCAPE '\\'
  UNION ALL
  SELECT function.proowner, grant_row.grantee
  FROM pg_catalog.pg_proc AS function
  INNER JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = function.pronamespace
  CROSS JOIN LATERAL aclexplode(function.proacl) AS grant_row
  WHERE namespace.nspname = 'public'
    AND function.proname LIKE 'workshop\\_%' ESCAPE '\\'
  UNION ALL
  SELECT type.typowner, grant_row.grantee
  FROM pg_catalog.pg_type AS type
  INNER JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = type.typnamespace
  CROSS JOIN LATERAL aclexplode(type.typacl) AS grant_row
  WHERE namespace.nspname = 'public'
    AND type.typname LIKE 'workshop\\_%' ESCAPE '\\'
),
constraint_policy AS (
  SELECT count(*)::int AS invalid
  FROM pg_catalog.pg_constraint AS constraint_row
  INNER JOIN pg_catalog.pg_class AS relation
    ON relation.oid = constraint_row.conrelid
  INNER JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = relation.relnamespace
  WHERE namespace.nspname = 'public'
    AND relation.relname LIKE 'workshop\\_%' ESCAPE '\\'
    AND NOT constraint_row.convalidated
),
index_policy AS (
  SELECT count(*)::int AS invalid
  FROM pg_catalog.pg_index AS index_row
  INNER JOIN pg_catalog.pg_class AS relation
    ON relation.oid = index_row.indrelid
  INNER JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = relation.relnamespace
  WHERE namespace.nspname = 'public'
    AND relation.relname LIKE 'workshop\\_%' ESCAPE '\\'
    AND (NOT index_row.indisvalid OR NOT index_row.indisready)
),
trigger_policy AS (
  SELECT count(*)::int AS disabled
  FROM pg_catalog.pg_trigger AS trigger
  INNER JOIN pg_catalog.pg_class AS relation
    ON relation.oid = trigger.tgrelid
  INNER JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = relation.relnamespace
  WHERE namespace.nspname = 'public'
    AND relation.relname LIKE 'workshop\\_%' ESCAPE '\\'
    AND NOT trigger.tgisinternal
    AND trigger.tgenabled = 'D'
)
SELECT
  current_database_entry.datdba = active_role.oid
    AS "databaseOwnedByCurrentRole",
  namespace.nspowner = active_role.oid AS "namespaceOwnedByCurrentRole",
  namespace.nspowner = database_owner_role.oid
    AS "namespaceOwnedByDatabaseOwner",
  (
    SELECT count(*)::int
    FROM owned_objects
    WHERE owner <> active_role.oid
  ) AS "foreignOwnerCount",
  (
    SELECT count(*)::int
    FROM object_grants
    WHERE grantee = 0
  ) AS "publicWorkshopGrantCount",
  (
    SELECT count(*)::int
    FROM object_grants
    WHERE grantee <> 0 AND grantee <> owner
  ) AS "foreignWorkshopGrantCount",
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_default_acl AS default_acl
    WHERE default_acl.defaclrole = active_role.oid
      AND (
        default_acl.defaclnamespace = 0
        OR default_acl.defaclnamespace = namespace.oid
      )
  ) AS "defaultPrivilegeCount",
  constraint_policy.invalid AS "invalidConstraintCount",
  index_policy.invalid AS "invalidIndexCount",
  trigger_policy.disabled AS "disabledTriggerCount"
FROM pg_catalog.pg_namespace AS namespace
INNER JOIN pg_catalog.pg_roles AS active_role
  ON active_role.rolname = current_user
INNER JOIN pg_catalog.pg_roles AS database_owner_role
  ON database_owner_role.rolname = 'pg_database_owner'
INNER JOIN pg_catalog.pg_database AS current_database_entry
  ON current_database_entry.datname = current_database()
CROSS JOIN constraint_policy
CROSS JOIN index_policy
CROSS JOIN trigger_policy
WHERE namespace.nspname = 'public'
`;

function parseSingle<Schema extends z.ZodType>(
  schema: Schema,
  rows: readonly unknown[],
): z.output<Schema> {
  if (rows.length !== 1) {
    throw new Error('WORKSHOP_REMOTE_CATALOG_INVALID_RESULT');
  }
  return schema.parse(rows[0]);
}

export type WorkshopRemoteOwnershipPolicy = z.infer<typeof ownershipPolicySchema>;

export function isWorkshopRemoteOwnershipPolicySafe(
  policy: WorkshopRemoteOwnershipPolicy,
): boolean {
  return policy.databaseOwnedByCurrentRole
    && (
      policy.namespaceOwnedByCurrentRole
      || policy.namespaceOwnedByDatabaseOwner
    )
    && policy.foreignOwnerCount === 0
    && policy.publicWorkshopGrantCount === 0
    && policy.foreignWorkshopGrantCount === 0
    && policy.defaultPrivilegeCount === 0
    && policy.invalidConstraintCount === 0
    && policy.invalidIndexCount === 0
    && policy.disabledTriggerCount === 0;
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function databaseErrorCode(error: unknown): string {
  if (
    typeof error === 'object'
    && error !== null
    && 'code' in error
    && typeof error.code === 'string'
    && /^[A-Z0-9_]+$/u.test(error.code)
  ) {
    return error.code;
  }
  return 'UNKNOWN';
}

async function queryRemoteCatalog(
  session: RemoteCatalogSession,
  stage: string,
  sql: string,
) {
  try {
    return await session.query(sql);
  } catch (error) {
    throw new Error(
      `WORKSHOP_REMOTE_CATALOG_QUERY_FAILED:${stage}:${
        databaseErrorCode(error)
      }`,
    );
  }
}

function catalogPort(session: RemoteCatalogSession): WorkshopCatalogQueryPort {
  let queryIndex = 0;
  return Object.freeze({
    query: async <Row extends Record<string, unknown>>(sql: string) => {
      queryIndex += 1;
      const result = await queryRemoteCatalog(
        session,
        `catalog-${queryIndex}`,
        sql,
      );
      return Object.freeze({ rows: result.rows as readonly Row[] });
    },
  });
}

export async function verifyWorkshopRemoteCatalog(
  session: RemoteCatalogSession,
  input: Readonly<{
    target: RemoteCatalogTarget;
    providerProjectId: string;
    expectedDatabaseName: string;
    referenceCatalog: Awaited<ReturnType<typeof verifyPGliteCurrentLineage>>;
    plan: Parameters<typeof reconcileWorkshopMigrationJournal>[0];
  }>,
) {
  const providerProjectId = providerProjectIdSchema.parse(input.providerProjectId);
  const identity = parseSingle(
    identitySchema,
    (await queryRemoteCatalog(session, 'identity', identitySql)).rows,
  );
  if (
    identity.databaseName !== input.expectedDatabaseName
    || identity.serverVersionNum < 170_000
    || identity.serverVersionNum >= 180_000
    || identity.currentSchema !== 'public'
    || identity.inRecovery
    || identity.transactionReadOnly !== 'off'
  ) {
    throw new Error('WORKSHOP_REMOTE_CATALOG_TARGET_MISMATCH');
  }
  const journalState = parseSingle(
    journalStateSchema,
    (await queryRemoteCatalog(session, 'journal-state', journalStateSql)).rows,
  );
  if (!journalState.exists) {
    throw new Error('WORKSHOP_REMOTE_CATALOG_JOURNAL_MISSING');
  }
  const journalRows = (
    await queryRemoteCatalog(session, 'journal', journalSql)
  ).rows.map(
    (row) => journalRowSchema.parse(row),
  );
  const reconciliation = reconcileWorkshopMigrationJournal(
    input.plan,
    journalRows,
    true,
  );
  if (reconciliation.appliedCount !== input.plan.length) {
    throw new Error('WORKSHOP_REMOTE_CATALOG_JOURNAL_MISMATCH');
  }

  const remoteCatalog = await readWorkshopCatalog(catalogPort(session));
  const remotePolicy = verifyWorkshopCatalogPolicy(remoteCatalog);
  const ownershipPolicy = parseSingle(
    ownershipPolicySchema,
    (
      await queryRemoteCatalog(session, 'ownership-policy', ownershipPolicySql)
    ).rows,
  );
  if (!isWorkshopRemoteOwnershipPolicySafe(ownershipPolicy)) {
    throw new Error(
      `WORKSHOP_REMOTE_CATALOG_SECURITY_POLICY_FAILED:${
        JSON.stringify(ownershipPolicy)
      }`,
    );
  }

  const referenceManifest = createWorkshopCatalogManifest(
    normalizeWorkshopCatalogRuntimeOwnership(input.referenceCatalog.catalog),
  );
  const remoteManifest = createWorkshopCatalogManifest(
    normalizeWorkshopCatalogRuntimeOwnership(remoteCatalog),
  );
  const differences = compareWorkshopCatalogManifests(
    referenceManifest,
    remoteManifest,
  );
  if (differences.length > 0) {
    throw new Error(
      `WORKSHOP_REMOTE_CATALOG_PARITY_FAILED:${JSON.stringify(
        differences.slice(0, 20),
      )}`,
    );
  }

  return Object.freeze({
    schemaVersion: 1 as const,
    data: Object.freeze({
      target: input.target,
      providerProjectId,
      databaseName: identity.databaseName,
      serverVersionNum: identity.serverVersionNum,
      migrationCount: reconciliation.appliedCount,
      catalogSummary: summarizeWorkshopCatalog(remoteCatalog),
      manifestSha256: sha256(JSON.stringify(remoteManifest)),
      differenceCount: differences.length,
      policy: Object.freeze({
        ...remotePolicy,
        ...ownershipPolicy,
      }),
    }),
  });
}

function parseTarget(value: string | undefined): RemoteCatalogTarget {
  if (value === 'preview' || value === 'production') return value;
  throw new Error('WORKSHOP_REMOTE_CATALOG_TARGET_INVALID');
}

function formatRemoteCatalogFailure(error: unknown): string {
  if (
    error instanceof Error
    && error.message.startsWith('WORKSHOP_REMOTE_CATALOG_')
  ) {
    return error.message;
  }
  if (error instanceof z.ZodError) {
    return `WORKSHOP_REMOTE_CATALOG_INVALID_RESULT:${
      error.issues
        .map(({ code, path }) => `${path.join('.') || '<root>'}:${code}`)
        .join(',')
    }`;
  }
  if (
    typeof error === 'object'
    && error !== null
    && 'code' in error
    && typeof error.code === 'string'
    && /^[A-Z0-9_]+$/u.test(error.code)
  ) {
    return `WORKSHOP_REMOTE_CATALOG_DATABASE_ERROR:${error.code}`;
  }
  return 'WORKSHOP_REMOTE_CATALOG_UNCLASSIFIED_ERROR';
}

function adaptPoolClient(client: PoolClient): RemoteCatalogSession {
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
  const providerProjectId = providerProjectIdSchema.parse(
    process.env[config.projectVariable],
  );
  const connection = loadWorkshopMigrationConnection(config.connectionVariable);
  const temporaryDirectory = await mkdtemp(
    join(tmpdir(), 'daoyuan-workshop-remote-catalog-'),
  );
  const lineage = await freezeWorkshopMigrationLineage(
    join(temporaryDirectory, 'lineage'),
  );
  const referenceCatalog = await verifyPGliteCurrentLineage(lineage);

  neonConfig.webSocketConstructor = WebSocket;
  const pool = new Pool({
    connectionString: connection.connectionString,
    max: 1,
    connectionTimeoutMillis: 15_000,
    idleTimeoutMillis: 5_000,
    query_timeout: 60_000,
    statement_timeout: 60_000,
    lock_timeout: 5_000,
    idle_in_transaction_session_timeout: 30_000,
    application_name: `daoyuan-workshop-catalog-${target}`,
  });
  let client: PoolClient | undefined;
  let failed = false;
  try {
    client = await pool.connect();
    const evidence = await verifyWorkshopRemoteCatalog(
      adaptPoolClient(client),
      {
        target,
        providerProjectId,
        expectedDatabaseName: connection.databaseName,
        referenceCatalog,
        plan: lineage.plan,
      },
    );
    process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
  } catch (error) {
    failed = true;
    process.stderr.write(
      `Workshop remote catalog verification failed: ${
        formatRemoteCatalogFailure(error)
      }.\n`,
    );
    process.exitCode = 1;
  } finally {
    client?.release(failed);
    await pool.end();
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch(() => {
    process.stderr.write('Workshop remote catalog verification cleanup failed.\n');
    process.exitCode = 1;
  });
}
