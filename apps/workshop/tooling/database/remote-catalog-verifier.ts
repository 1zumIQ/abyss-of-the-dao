import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Pool, type PoolClient } from 'pg';
import { z } from 'zod';

import {
  compareWorkshopCatalogManifests,
  createWorkshopCatalogManifest,
  normalizeWorkshopCatalogRuntimeOwnership,
  readWorkshopCatalog,
  summarizeWorkshopCatalog,
  type WorkshopCatalog,
  type WorkshopCatalogQueryPort,
} from '@daoyuan/database/tooling/workshop/database-catalog';
import {
  freezeWorkshopMigrationLineage,
  verifyPGliteCurrentLineage,
  verifyWorkshopCatalogPolicy,
} from '@daoyuan/database/tooling/workshop/current-lineage-verifier';
import {
  loadWorkshopPostgresConfiguration,
} from './drizzle-config';
import {
  assertWorkshopMigrationTargetSafe,
  workshopMigrationJournalSql,
  workshopTargetIdentitySchema,
  workshopTargetIdentitySql,
} from '@daoyuan/database/tooling/workshop/migration-plumbing';
import {
  reconcileWorkshopMigrationJournal,
} from '@daoyuan/database/tooling/workshop/migration-contract';
import { withPostgresPoolClient } from '@daoyuan/database/tooling/workshop/postgres-pool-session';
import {
  formatWorkshopRebaselineFailure,
  projectWorkshopRebaselineError,
  throwWorkshopRebaselineOperationError,
  WorkshopRebaselineError,
  wrapWorkshopRebaselineError,
} from './rebaseline-errors';

type RemoteCatalogTarget = 'preview' | 'production';

const providerProjectIdSchema = z.string()
  .min(1)
  .max(255)
  .regex(/^[A-Za-z0-9_-]+$/u).nullable();
const identitySchema = workshopTargetIdentitySchema.extend({
  serverVersionNum: z.string().regex(/^[0-9]+$/u).transform(Number),
}).transform((identity) => ({
  ...identity,
  databaseName: identity.currentDatabase,
}));
const journalStateSchema = z.object({ exists: z.boolean() }).strict();
const catalogRowSchema = z.record(z.string(), z.unknown());
const rebaselineGuardTriggerNames = new Set([
  'workshop_rebaseline_dml_fence',
  'workshop_rebaseline_truncate_fence',
]);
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

const identitySql = workshopTargetIdentitySql;

const journalStateSql = `
SELECT to_regclass('drizzle.__workshop_migrations') IS NOT NULL AS "exists"
`;

const journalSql = workshopMigrationJournalSql;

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

async function queryRemoteCatalog(
  session: RemoteCatalogSession,
  stage: string,
  sql: string,
) {
  try {
    return await session.query(sql);
  } catch (error) {
    throw wrapWorkshopRebaselineError(error, {
      code: 'WORKSHOP_REMOTE_CATALOG_QUERY_FAILED',
      stage: `WORKSHOP_REMOTE_CATALOG_${
        stage.toUpperCase().replaceAll('-', '_')
      }_QUERY_FAILED`,
    });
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

async function readWorkshopRemoteCatalogSnapshotInternal(
  session: RemoteCatalogSession,
  projectManifestCatalog: (catalog: WorkshopCatalog) => WorkshopCatalog,
) {
  const catalog = await readWorkshopCatalog(catalogPort(session));
  const ownershipResult = await queryRemoteCatalog(session, 'ownership-policy', ownershipPolicySql);
  const ownershipPolicy = parseSingle(ownershipPolicySchema, ownershipResult.rows);
  const manifest = createWorkshopCatalogManifest(
    normalizeWorkshopCatalogRuntimeOwnership(projectManifestCatalog(catalog)),
  );
  return Object.freeze({
    catalog,
    manifest,
    summary: summarizeWorkshopCatalog(catalog),
    manifestSha256: sha256(JSON.stringify(manifest)),
    ownershipPolicy: Object.freeze(ownershipPolicy),
    ownershipPolicySafe: isWorkshopRemoteOwnershipPolicySafe(ownershipPolicy),
  });
}

export function readWorkshopRemoteCatalogSnapshot(
  session: RemoteCatalogSession,
) {
  return readWorkshopRemoteCatalogSnapshotInternal(session, catalog => catalog);
}

function excludeRebaselineGuardTriggers(
  catalog: WorkshopCatalog,
): WorkshopCatalog {
  return {
    ...catalog,
    triggers: catalog.triggers.filter((canonicalRow) => {
      const row = catalogRowSchema.parse(JSON.parse(canonicalRow) as unknown);
      return !rebaselineGuardTriggerNames.has(String(row.trigger_name));
    }),
  };
}

export function readWorkshopRemoteCatalogSnapshotDuringRebaseline(
  session: RemoteCatalogSession,
) {
  return readWorkshopRemoteCatalogSnapshotInternal(
    session,
    excludeRebaselineGuardTriggers,
  );
}

export async function verifyWorkshopRemoteCatalog(
  session: RemoteCatalogSession,
  input: Readonly<{
    target: RemoteCatalogTarget;
    providerProjectId?: string | null;
    expectedDatabaseName: string;
    expectedRole?: string;
    supabaseCandidate?: boolean;
    requiredAccess?: 'read-only' | 'read-write';
    referenceCatalog: Awaited<ReturnType<typeof verifyPGliteCurrentLineage>>;
    plan: Parameters<typeof reconcileWorkshopMigrationJournal>[0];
  }>,
) {
  const providerProjectId = providerProjectIdSchema.parse(input.providerProjectId ?? null);
  const identity = parseSingle(
    identitySchema,
    (await queryRemoteCatalog(session, 'identity', identitySql)).rows,
  );
  try {
    assertWorkshopMigrationTargetSafe(identity, input.expectedDatabaseName, input.requiredAccess, input.expectedRole);
    if (input.supabaseCandidate && input.expectedRole === undefined) throw new Error('Candidate owner is required');
  } catch (error) {
    throw new WorkshopRebaselineError({
      code: 'WORKSHOP_REMOTE_CATALOG_TARGET_MISMATCH',
      stage: 'WORKSHOP_REMOTE_CATALOG_TARGET_MISMATCH',
      cause: error,
    });
  }
  const journalState = parseSingle(
    journalStateSchema,
    (await queryRemoteCatalog(session, 'journal-state', journalStateSql)).rows,
  );
  if (!journalState.exists) {
    throw new WorkshopRebaselineError({
      code: 'WORKSHOP_REMOTE_CATALOG_JOURNAL_MISSING',
      stage: 'WORKSHOP_REMOTE_CATALOG_JOURNAL_MISSING',
    });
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
    throw new WorkshopRebaselineError({
      code: 'WORKSHOP_REMOTE_CATALOG_JOURNAL_MISMATCH',
      stage: 'WORKSHOP_REMOTE_CATALOG_JOURNAL_MISMATCH',
    });
  }

  // Candidate grants belong to provisioning SQL and behavior smoke tests.
  const structuralCatalog = (catalog: WorkshopCatalog): WorkshopCatalog => ({
    ...catalog,
    defaultPrivileges: input.supabaseCandidate ? [] : catalog.defaultPrivileges,
  });
  const remoteSnapshot = await readWorkshopRemoteCatalogSnapshotInternal(session, structuralCatalog);
  const remoteCatalog = remoteSnapshot.catalog;
  const remotePolicy = verifyWorkshopCatalogPolicy(remoteCatalog);
  const ownershipPolicy = input.supabaseCandidate
    ? { businessObjectsOwnedByCurrentRole: remoteSnapshot.ownershipPolicy.foreignOwnerCount === 0 }
    : remoteSnapshot.ownershipPolicy;
  const ownershipSafe = input.supabaseCandidate
    ? remoteSnapshot.ownershipPolicy.foreignOwnerCount === 0
    : remoteSnapshot.ownershipPolicySafe;
  if (!ownershipSafe) {
    throw new WorkshopRebaselineError({
      code: 'WORKSHOP_REMOTE_CATALOG_SECURITY_POLICY_FAILED',
      stage: 'WORKSHOP_REMOTE_CATALOG_SECURITY_POLICY_FAILED',
      cause: new Error(JSON.stringify(ownershipPolicy)),
    });
  }

  const referenceManifest = createWorkshopCatalogManifest(
    normalizeWorkshopCatalogRuntimeOwnership(structuralCatalog(input.referenceCatalog.catalog)),
  );
  const differences = compareWorkshopCatalogManifests(
    referenceManifest,
    remoteSnapshot.manifest,
  );
  if (differences.length > 0) {
    throw new WorkshopRebaselineError({
      code: 'WORKSHOP_REMOTE_CATALOG_PARITY_FAILED',
      stage: 'WORKSHOP_REMOTE_CATALOG_PARITY_FAILED',
      cause: new Error(JSON.stringify(differences.slice(0, 20))),
    });
  }

  return Object.freeze({
    schemaVersion: 2 as const,
    data: Object.freeze({
      target: input.target,
      providerProjectId,
      roleName: identity.currentRole,
      databaseName: identity.databaseName,
      serverVersionNum: identity.serverVersionNum,
      migrationCount: reconciliation.appliedCount,
      catalogSummary: remoteSnapshot.summary,
      manifestSha256: remoteSnapshot.manifestSha256,
      differenceCount: differences.length,
      permissionVerification: input.supabaseCandidate ? 'deployment-role-tests-required' : 'existing-neon-policy',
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

/** Verifies the remote catalog against the frozen local lineage in one read-only transaction. */
export async function runWorkshopRemoteCatalogVerification(
  target: RemoteCatalogTarget,
  connection: ReturnType<typeof loadWorkshopPostgresConfiguration>,
) {
  const providerProjectId = connection.providerProjectId;
  const temporaryDirectory = await mkdtemp(
    join(tmpdir(), 'daoyuan-workshop-remote-catalog-'),
  );
  const lineage = await freezeWorkshopMigrationLineage(
    join(temporaryDirectory, 'lineage'),
  );
  const referenceCatalog = await verifyPGliteCurrentLineage(lineage);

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
  let operationError: unknown;
  let evidence;
  try {
    evidence = await withPostgresPoolClient(
      pool,
      async (client: PoolClient) => {
        await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const result = await verifyWorkshopRemoteCatalog(adaptPoolClient(client), {
          target,
          providerProjectId,
          expectedDatabaseName: connection.identity.database,
          expectedRole: connection.identity.role,
          supabaseCandidate: connection.candidate,
          requiredAccess: 'read-only',
          referenceCatalog,
          plan: lineage.plan,
        });
        await client.query('COMMIT');
        return { ...result, data: { ...result.data, connectionTarget: connection.identity } };
      },
    );
  } catch (error) {
    operationError = error;
  }
  const cleanupErrors: unknown[] = [];
  try {
    await rm(temporaryDirectory, { recursive: true, force: true });
  } catch (error) {
    cleanupErrors.push(error);
  }
  if (cleanupErrors.length > 0) {
    throwWorkshopRebaselineOperationError(operationError, cleanupErrors, {
      code: 'REMOTE_CATALOG_CLEANUP_FAILED',
    });
  }
  if (operationError !== undefined) {
    throw wrapWorkshopRebaselineError(operationError, {
      code: 'REMOTE_CATALOG_VERIFICATION_FAILED',
    });
  }
  return evidence!;
}

/** A failure description that never quotes driver messages, SQL values or hosts. */
export function formatWorkshopRemoteCatalogFailure(error: unknown): string {
  return `Workshop remote catalog verification failed: ${formatWorkshopRebaselineFailure(projectWorkshopRebaselineError(error, {
    fallbackCode: 'REMOTE_CATALOG_VERIFICATION_FAILED',
    schemaCode: 'REMOTE_CATALOG_RESULT_INVALID',
  }))}.`;
}

async function main(): Promise<void> {
  const target = parseTarget(process.argv[2]);
  const evidence = await runWorkshopRemoteCatalogVerification(target, loadWorkshopPostgresConfiguration(target));
  process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch((error: unknown) => {
    process.stderr.write(`${formatWorkshopRemoteCatalogFailure(error)}\n`);
    process.exitCode = 1;
  });
}
