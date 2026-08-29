import { createHash } from 'node:crypto';

import { neonConfig, Pool, type PoolClient } from '@neondatabase/serverless';
import { v7 as uuidV7 } from 'uuid';
import { z } from 'zod';
import WebSocket from 'ws';

import {
  prepareWorkshopRegistryDeploymentHook,
} from '../deployment/registry-metadata-hook';
import {
  assertWorkshopRebaselineControlTarget,
  createWorkshopRebaselineControl,
  createWorkshopRebaselineControlState,
  dropWorkshopRebaselineControlState,
  inventoryIsAuthorizedSubset,
  readWorkshopRebaselineControl,
  recordWorkshopRebaselineAssetRawObjectKeys,
  requireWorkshopRebaselineAssetRawObjectKeys,
  updateWorkshopRebaselineControlPhase,
  workshopRebaselineR2ProbeByteLength,
  type WorkshopRebaselineControl,
  type WorkshopRebaselineControlSession,
} from './rebaseline-control';
import {
  assertWorkshopRebaselineCloudflareRetainedInventory,
  deleteWorkshopRebaselineCloudflareBucketObjects,
  deleteWorkshopRebaselineLegacyRawObjectsAndVerifyAbsent,
  probeWorkshopRebaselineCloudflareBucketWrite,
  readWorkshopRebaselineCloudflareEvidence,
  type WorkshopRebaselineCloudflareContract,
  type WorkshopRebaselineCloudflareEvidence,
} from './rebaseline-cloudflare';
import {
  workshopRebaselineRegistryTableNames,
  workshopRebaselineReadinessContract,
  type WorkshopRebaselineTarget,
} from './rebaseline-contract';
import {
  workshopDatabaseCatalogManifestSha256,
  workshopDatabaseRuntimeCatalogManifestSha256,
} from './deployment-compatibility';
import { withNeonPoolClient } from './neon-pool-session';
import {
  projectWorkshopRebaselineError,
  throwWorkshopRebaselineOperationError,
  withWorkshopRebaselineStage,
  WorkshopRebaselineError,
  wrapWorkshopRebaselineError,
} from './rebaseline-errors';
import {
  readWorkshopMigrationPlan,
} from './migration-contract';
import {
  workshopMigrationJournalSql,
  type FullRecordedMigrationJournalRow,
} from './migration-plumbing';
import {
  runWorkshopMigrations,
  type WorkshopMigrationSession,
} from './safe-migration-runner';
import { runWorkshopRegistryPublicationWindow } from './rebaseline-registry-publication';
import {
  withWorkshopRebaselineRollback,
  withWorkshopRebaselineTransaction,
} from './rebaseline-transaction';
import {
  readWorkshopRemoteCatalogSnapshotDuringRebaseline,
} from './remote-catalog-verifier';
import { readWorkshopRemoteDatabasePreflight } from './remote-preflight';
import { readWorkshopRebaselineDatabaseEvidence } from './rebaseline-database-evidence';

const operatorAdvisoryLockKeys = [1_768_199_543, 1_297_501_267] as const;
const databaseIdentifierSchema = z.string().regex(/^[a-z_][a-z0-9_]*$/u);
const tableNameSchema = z.string().regex(/^workshop_[a-z0-9_]+$/u);
const decimalSchema = z.string().regex(/^-?(?:0|[1-9][0-9]*)$/u);
const booleanResultSchema = z.object({ result: z.boolean() }).strict();
const terminatedClientRowSchema = z.object({
  pid: z.number().int().positive(),
  terminated: z.boolean(),
}).strict();
const fenceRowSchema = z.object({
  databaseDefaultReadOnly: z.enum(['off', 'on']),
  currentRoleOverrideCount: z.string().regex(/^(0|[1-9][0-9]*)$/u),
  guardFunctionExists: z.boolean(),
  guardTriggerCount: z.string().regex(/^(0|[1-9][0-9]*)$/u),
}).strict();
const readOnlyRowSchema = z.object({
  defaultTransactionReadOnly: z.enum(['off', 'on']),
  transactionReadOnly: z.enum(['off', 'on']),
}).strict();
const tableRowSchema = z.object({ tableName: tableNameSchema }).strict();
const resetStateSchema = z.object({
  workshopObjectCount: z.string().regex(/^(0|[1-9][0-9]*)$/u),
  journalExists: z.boolean(),
}).strict();
const uploadExpiryColumnSchema = z.object({
  columnName: z.enum([
    'upload_deadline_at',
    'upload_token_expires_at',
  ]),
  isTimestampWithTimeZone: z.boolean(),
  isNotNull: z.boolean(),
  isOrdinary: z.boolean(),
}).strict();
const uploadExpiryValueSchema = z.object({
  expiresAtEpochMilliseconds: decimalSchema,
}).strict();
const legacyRawRowSchema = z.object({
  uploadIntentId: z.uuidv7(),
  environment: z.enum(['preview', 'production']),
  pathname: z.string().min(1).max(1_024),
}).strict();
const legacyGcObjectRowSchema = z.object({
  privateObjectId: z.uuidv7(),
}).strict();
const activityRowSchema = z.object({
  nonIdleClientConnections: z.string().regex(/^(0|[1-9][0-9]*)$/u),
  openTransactions: z.string().regex(/^(0|[1-9][0-9]*)$/u),
}).strict();

const registryWritableTables = new Set<string>(
  workshopRebaselineRegistryTableNames,
);

const targetOrigins = Object.freeze({
  preview: 'https://preview.daoyuan.mayuworld.com',
  production: 'https://daoyuan.mayuworld.com',
});
const registryPublicationTimeoutMilliseconds = 240_000;
const registryPublicationPollMilliseconds = 1_000;

type OperatorSession = WorkshopRebaselineControlSession & WorkshopMigrationSession;

export type WorkshopRebaselineOperatorInput = Readonly<{
  target: WorkshopRebaselineTarget;
  contract: WorkshopRebaselineCloudflareContract;
  cloudflare: Readonly<{
    accountId: string;
    apiToken: string;
    initialEvidence: WorkshopRebaselineCloudflareEvidence;
  }>;
  database: Readonly<{
    connectionString: string;
    client: PoolClient;
    endpointId: string;
    roleName: string;
    targetJournalRows: readonly FullRecordedMigrationJournalRow[];
    targetCatalogManifestSha256: string;
    targetRuntimeCatalogManifestSha256: string;
    targetCatalogTableCount: number;
    destructiveResetRequired: boolean;
  }>;
  repository: Readonly<{
    targetMigrationsTreeOid: string;
  }>;
  environment: Readonly<Record<string, string | undefined>>;
}>;

export type WorkshopRebaselineOperatorResult = Readonly<{
  schemaVersion: 1;
  environment: 'preview' | 'production';
  operationId: string | null;
  resumed: boolean;
  mutationPerformed: boolean;
  storage: Readonly<{
    publicDeletedObjectCount: number;
    privateDeletedObjectCount: number;
    publicInitialInventorySha256: string;
    privateInitialInventorySha256: string;
    verifiedEmptyBeforeDatabaseReset: boolean;
  }>;
  database: Readonly<{
    destructiveResetPerformed: boolean;
    firstMigrationApplyCount: number;
    secondMigrationApplyCount: number;
    journalEntryCount: number;
    catalogTableCount: number;
    catalogManifestSha256: string;
  }>;
  registry: Readonly<{
    publicationAction: string;
    publicObjectCount: number;
    privateObjectCount: number;
  }>;
  probes: Readonly<{
    healthStatus: number;
    readinessStatus: number;
    currentPointerStatus: number;
    registryStatus: number;
  }>;
  fenceReleased: boolean;
}>;

export function workshopRebaselineOperatorFailure(
  error: unknown,
) {
  return projectWorkshopRebaselineError(error, {
    fallbackCode: 'OPERATOR_APPLY_FAILED',
  });
}

function fail(code: string, mutationPerformed = false): never {
  throw new WorkshopRebaselineError({
    code,
    stage: code,
    mutationPerformed,
  });
}

function requiredOperatorEnvironmentValue(
  input: WorkshopRebaselineOperatorInput,
  name: string,
): string {
  const value = input.environment[name];
  if (typeof value !== 'string' || value.length === 0) {
    fail('OPERATOR_ENVIRONMENT_VALUE_MISSING');
  }
  return value;
}

function adaptPoolClient(client: PoolClient): OperatorSession {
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

function quoteDatabaseIdentifier(identifier: string): string {
  return `"${databaseIdentifierSchema.parse(identifier)}"`;
}

async function singleRow(
  session: WorkshopRebaselineControlSession,
  sql: string,
  values?: readonly unknown[],
): Promise<unknown> {
  const result = await session.query(sql, values);
  if (result.rows.length !== 1) fail('DATABASE_RESULT_INVALID');
  return result.rows[0];
}

function createVerificationPool(
  connectionString: string,
  target: WorkshopRebaselineTarget,
): Pool {
  neonConfig.webSocketConstructor = WebSocket;
  return new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 15_000,
    idleTimeoutMillis: 5_000,
    query_timeout: 60_000,
    statement_timeout: 60_000,
    lock_timeout: 5_000,
    idle_in_transaction_session_timeout: 30_000,
    application_name: `daoyuan-workshop-${target.environment}-rebaseline-fence-verifier`,
  });
}

async function acquireOperatorLock(session: OperatorSession): Promise<void> {
  const result = booleanResultSchema.parse(await singleRow(session, `
SELECT pg_try_advisory_lock(
  ${operatorAdvisoryLockKeys[0]},
  ${operatorAdvisoryLockKeys[1]}
) AS "result"
`));
  if (!result.result) fail('ANOTHER_REBASELINE_OPERATOR_IS_ACTIVE');
}

async function releaseOperatorLock(session: OperatorSession): Promise<void> {
  const result = booleanResultSchema.parse(await singleRow(session, `
SELECT pg_advisory_unlock(
  ${operatorAdvisoryLockKeys[0]},
  ${operatorAdvisoryLockKeys[1]}
) AS "result"
`));
  if (!result.result) fail('REBASELINE_OPERATOR_LOCK_RELEASE_FAILED', true);
}

async function withOperatorLock<Result>(
  session: OperatorSession,
  mutationPerformed: () => boolean,
  action: () => Result | Promise<Result>,
): Promise<Result> {
  await acquireOperatorLock(session);
  let result: Result | undefined;
  let operationError: unknown;
  try {
    result = await action();
  } catch (error) {
    operationError = error;
  }

  let releaseError: unknown;
  try {
    await releaseOperatorLock(session);
  } catch (error) {
    releaseError = error;
  }
  if (releaseError !== undefined) {
    throwWorkshopRebaselineOperationError(
      operationError,
      [releaseError],
      {
        code: operationError === undefined
          ? 'REBASELINE_OPERATOR_LOCK_RELEASE_FAILED'
          : 'OPERATOR_APPLY_FAILED',
        mutationPerformed: mutationPerformed(),
      },
    );
  }
  if (operationError !== undefined) {
    throw wrapWorkshopRebaselineError(operationError, {
      code: 'OPERATOR_APPLY_FAILED',
      mutationPerformed: mutationPerformed(),
    });
  }
  return result as Result;
}

async function readFenceState(session: OperatorSession) {
  return fenceRowSchema.parse(await singleRow(session, `
WITH target_database AS (
  SELECT oid
  FROM pg_catalog.pg_database
  WHERE datname = current_database()
), active_role AS (
  SELECT oid
  FROM pg_catalog.pg_roles
  WHERE rolname = current_user
), database_setting AS (
  SELECT split_part(setting, '=', 2) AS value
  FROM pg_catalog.pg_db_role_setting AS role_setting
  INNER JOIN target_database
    ON target_database.oid = role_setting.setdatabase
  CROSS JOIN LATERAL unnest(role_setting.setconfig) AS setting
  WHERE role_setting.setrole = 0
    AND split_part(setting, '=', 1) = 'default_transaction_read_only'
), role_overrides AS (
  SELECT count(*)::text AS count
  FROM pg_catalog.pg_db_role_setting AS role_setting
  INNER JOIN active_role
    ON active_role.oid = role_setting.setrole
  CROSS JOIN LATERAL unnest(role_setting.setconfig) AS setting
  WHERE role_setting.setdatabase IN (0, (SELECT oid FROM target_database))
    AND split_part(setting, '=', 1) = 'default_transaction_read_only'
)
SELECT
  COALESCE((SELECT value FROM database_setting), 'off')
    AS "databaseDefaultReadOnly",
  (SELECT count FROM role_overrides) AS "currentRoleOverrideCount",
  to_regprocedure('workshop_rebaseline.reject_mutation()') IS NOT NULL
    AS "guardFunctionExists",
  (
    SELECT count(*)::text
    FROM pg_catalog.pg_trigger AS trigger_row
    INNER JOIN pg_catalog.pg_class AS relation
      ON relation.oid = trigger_row.tgrelid
    INNER JOIN pg_catalog.pg_namespace AS namespace
      ON namespace.oid = relation.relnamespace
    WHERE namespace.nspname = 'public'
      AND relation.relname LIKE 'workshop\\_%' ESCAPE '\\'
      AND trigger_row.tgname IN (
        'workshop_rebaseline_dml_fence',
        'workshop_rebaseline_truncate_fence'
      )
      AND NOT trigger_row.tgisinternal
  ) AS "guardTriggerCount"
`));
}

export async function readWorkshopRebaselineFenceEvidence(
  session: WorkshopRebaselineControlSession,
): Promise<Readonly<{
  databaseDefaultReadOnly: 'off' | 'on';
  currentRoleOverrideCount: number;
  guardFunctionExists: boolean;
  guardTriggerCount: number;
}>> {
  const state = await readFenceState(session as OperatorSession);
  return Object.freeze({
    databaseDefaultReadOnly: state.databaseDefaultReadOnly,
    currentRoleOverrideCount: Number(state.currentRoleOverrideCount),
    guardFunctionExists: state.guardFunctionExists,
    guardTriggerCount: Number(state.guardTriggerCount),
  });
}

async function setOperatorSessionWritable(session: OperatorSession): Promise<void> {
  await session.query('SET default_transaction_read_only TO off');
  await session.query('SET transaction_read_only TO off');
  const state = readOnlyRowSchema.parse(await singleRow(session, `
SELECT
  current_setting('default_transaction_read_only') AS "defaultTransactionReadOnly",
  current_setting('transaction_read_only') AS "transactionReadOnly"
`));
  if (
    state.defaultTransactionReadOnly !== 'off'
    || state.transactionReadOnly !== 'off'
  ) fail('OPERATOR_SESSION_IS_NOT_WRITABLE');
}

async function alterDatabaseReadOnly(
  session: OperatorSession,
  target: WorkshopRebaselineTarget,
  enabled: boolean,
): Promise<void> {
  const database = quoteDatabaseIdentifier(target.databaseName);
  await session.query(enabled
    ? `ALTER DATABASE ${database} SET default_transaction_read_only TO on`
    : `ALTER DATABASE ${database} RESET default_transaction_read_only`);
}

async function terminateOtherDatabaseClients(
  session: OperatorSession,
): Promise<void> {
  const result = await session.query(`
WITH operator_role AS (
  SELECT oid
  FROM pg_catalog.pg_roles
  WHERE rolname = current_user
), candidates AS MATERIALIZED (
  SELECT pid
  FROM pg_catalog.pg_stat_activity
  WHERE datname = current_database()
    AND pid <> pg_backend_pid()
    AND backend_type = 'client backend'
    AND usesysid = (SELECT oid FROM operator_role)
)
SELECT
  pid,
  pg_terminate_backend(pid, 5000) AS terminated
FROM candidates
ORDER BY pid
`);
  for (const row of result.rows) {
    if (!terminatedClientRowSchema.parse(row).terminated) {
      fail('DATABASE_CLIENT_TERMINATION_UNCONFIRMED', true);
    }
  }
}

async function verifyFreshConnectionReadOnly(
  input: WorkshopRebaselineOperatorInput,
  expected: 'off' | 'on',
  verifyGuards = false,
): Promise<void> {
  const pool = createVerificationPool(
    input.database.connectionString,
    input.target,
  );
  await withWorkshopRebaselineStage({
    code: 'FRESH_CONNECTION_VERIFICATION_FAILED',
    mutationPerformed: true,
  }, () => withNeonPoolClient<PoolClient>(pool, async (client) => {
    const stateResult = await client.query(`
SELECT
  current_setting('default_transaction_read_only') AS "defaultTransactionReadOnly",
  current_setting('transaction_read_only') AS "transactionReadOnly"
`);
    if (stateResult.rows.length !== 1) fail('FENCE_FRESH_CONNECTION_INVALID', true);
    const state = readOnlyRowSchema.parse(stateResult.rows[0]);
    if (
      state.defaultTransactionReadOnly !== expected
      || state.transactionReadOnly !== expected
    ) fail('FENCE_FRESH_CONNECTION_MISMATCH', true);

    if (verifyGuards) {
      const guardRejected = await withWorkshopRebaselineRollback(
        adaptPoolClient(client),
        {
          code: 'REGISTRY_WRITE_GUARD_PROBE_FAILED',
          mutationPerformed: true,
        },
        async () => {
          try {
            await client.query(
              'DELETE FROM public.workshop_packages WHERE false',
            );
            return false;
          } catch (error) {
            if (
              error instanceof Error
              && 'code' in error
              && error.code === '55000'
            ) return true;
            throw error;
          }
        },
      );
      if (!guardRejected) fail('REGISTRY_WRITE_WINDOW_GUARD_INEFFECTIVE', true);

      await withWorkshopRebaselineRollback(
        adaptPoolClient(client),
        {
          code: 'REGISTRY_WRITABLE_TABLE_PROBE_FAILED',
          mutationPerformed: true,
        },
        async () => {
        await client.query(
          'DELETE FROM public.workshop_registry_heads WHERE false',
        );
        },
      );
    }
  }));
}

async function ensureReadOnlyFence(
  session: OperatorSession,
  input: WorkshopRebaselineOperatorInput,
  control: WorkshopRebaselineControl,
): Promise<WorkshopRebaselineControl> {
  const initial = readFenceState(session);
  const state = await initial;
  if (Number(state.currentRoleOverrideCount) !== 0) {
    fail('DATABASE_ROLE_OVERRIDES_READ_ONLY_FENCE');
  }

  if (state.databaseDefaultReadOnly === 'off') {
    if (
      control.phase !== 'preparing-fence'
      && control.phase !== 'registry-write-window'
      && control.phase !== 'verified'
    ) {
      fail('DATABASE_READ_ONLY_FENCE_WAS_LOST', true);
    }
    if (
      control.phase === 'registry-write-window'
      || control.phase === 'verified'
    ) {
      if (!state.guardFunctionExists || Number(state.guardTriggerCount) === 0) {
        fail('REGISTRY_WRITE_WINDOW_GUARD_WAS_LOST', true);
      }
    }
    await withWorkshopRebaselineStage({
      code: 'DATABASE_READ_ONLY_FENCE_INSTALL_FAILED',
      mutationPerformed: true,
    }, () => alterDatabaseReadOnly(session, input.target, true));
  }
  await withWorkshopRebaselineStage({
    code: 'DATABASE_CLIENT_TERMINATION_FAILED',
    mutationPerformed: true,
  }, () => terminateOtherDatabaseClients(session));
  await withWorkshopRebaselineStage({
    code: 'FRESH_READ_ONLY_CONNECTION_VERIFICATION_FAILED',
    mutationPerformed: true,
  }, () => verifyFreshConnectionReadOnly(input, 'on'));
  const verified = await readFenceState(session);
  if (verified.databaseDefaultReadOnly !== 'on') {
    fail('DATABASE_READ_ONLY_FENCE_UNVERIFIED', true);
  }
  return control.phase === 'preparing-fence'
    ? withWorkshopRebaselineStage({
        code: 'REBASELINE_CONTROL_PHASE_UPDATE_FAILED',
        mutationPerformed: true,
      }, () => updateWorkshopRebaselineControlPhase(session, control, 'fenced'))
    : control;
}

async function prepareOperatorControl(
  session: OperatorSession,
  input: WorkshopRebaselineOperatorInput,
  operation: 'asset-in-place' | 'destructive-reset',
): Promise<Readonly<{
  control: WorkshopRebaselineControl;
  resumed: boolean;
}>> {
  const existing = await readWorkshopRebaselineControl(session);
  if (existing !== null) {
    assertWorkshopRebaselineControlTarget(existing, {
      operation,
      target: input.target,
      endpointId: input.database.endpointId,
      roleName: input.database.roleName,
      cloudflareAccountId: input.cloudflare.accountId,
      targetMigrationsTreeOid: input.repository.targetMigrationsTreeOid,
      targetCatalogManifestSha256:
        input.database.targetCatalogManifestSha256,
    });
    return Object.freeze({ control: existing, resumed: true });
  }
  const fence = await readFenceState(session);
  if (fence.databaseDefaultReadOnly !== 'off') {
    fail('UNOWNED_DATABASE_READ_ONLY_FENCE');
  }
  const control = createWorkshopRebaselineControl({
    operation,
    target: input.target,
    endpointId: input.database.endpointId,
    roleName: input.database.roleName,
    cloudflareAccountId: input.cloudflare.accountId,
    targetMigrationsTreeOid: input.repository.targetMigrationsTreeOid,
    targetCatalogManifestSha256:
      input.database.targetCatalogManifestSha256,
    publicInventory: input.cloudflare.initialEvidence.buckets.public,
    privateInventory: input.cloudflare.initialEvidence.buckets.private,
  });
  await createWorkshopRebaselineControlState(session, control);
  return Object.freeze({ control, resumed: false });
}

async function readAndAssertAssetRetainedStorage(
  input: WorkshopRebaselineOperatorInput,
  control: WorkshopRebaselineControl,
): Promise<WorkshopRebaselineCloudflareEvidence> {
  const rawKeys = new Set(
    requireWorkshopRebaselineAssetRawObjectKeys(control),
  );
  const storage = await readWorkshopRebaselineCloudflareEvidence(
    input.contract,
    {
      accountId: input.cloudflare.accountId,
      apiToken: input.cloudflare.apiToken,
    },
  );
  assertWorkshopRebaselineCloudflareRetainedInventory({
    initial: control.initialStorage.public,
    current: storage.buckets.public,
    removedKeys: new Set(),
  });
  assertWorkshopRebaselineCloudflareRetainedInventory({
    initial: control.initialStorage.private,
    current: storage.buckets.private,
    removedKeys: rawKeys,
  });
  return storage;
}

type LegacyRawRow = z.infer<typeof legacyRawRowSchema>;

export async function readWorkshopRebaselineUploadGrantExpiresAt(
  session: WorkshopRebaselineControlSession,
): Promise<number> {
  const columns = await session.query(`
SELECT
  attribute.attname AS "columnName",
  attribute.atttypid = 'pg_catalog.timestamptz'::regtype
    AS "isTimestampWithTimeZone",
  attribute.attnotnull AS "isNotNull",
  attribute.attgenerated = '' AND attribute.attidentity = '' AS "isOrdinary"
FROM pg_catalog.pg_attribute AS attribute
WHERE attribute.attrelid = 'public.workshop_image_upload_intents'::regclass
  AND attribute.attname IN ('upload_deadline_at', 'upload_token_expires_at')
  AND attribute.attnum > 0
  AND NOT attribute.attisdropped
ORDER BY attribute.attname
`);
  if (columns.rows.length !== 1) fail('UPLOAD_GRANT_EXPIRY_SCHEMA_INVALID');
  const column = uploadExpiryColumnSchema.parse(columns.rows[0]);
  if (
    !column.isTimestampWithTimeZone
    || !column.isNotNull
    || !column.isOrdinary
  ) fail('UPLOAD_GRANT_EXPIRY_SCHEMA_INVALID');

  const expirySql = column.columnName === 'upload_deadline_at'
    ? `
SELECT COALESCE(
  floor(extract(epoch FROM max(upload_deadline_at)) * 1000)::bigint,
  0::bigint
)::text AS "expiresAtEpochMilliseconds"
FROM public.workshop_image_upload_intents
`
    : `
SELECT COALESCE(
  floor(extract(epoch FROM max(upload_token_expires_at)) * 1000)::bigint,
  0::bigint
)::text AS "expiresAtEpochMilliseconds"
FROM public.workshop_image_upload_intents
`;
  const expiry = uploadExpiryValueSchema.parse(await singleRow(
    session,
    expirySql,
  ));
  const expiresAt = Number(expiry.expiresAtEpochMilliseconds);
  if (!Number.isSafeInteger(expiresAt)) fail('UPLOAD_GRANT_EXPIRY_INVALID');
  return expiresAt;
}

async function readLegacyAssetRebaselineSource(
  session: OperatorSession,
  target: WorkshopRebaselineTarget,
): Promise<Readonly<{
  raw: readonly LegacyRawRow[];
  gcPrivateObjectIds: readonly string[];
  uploadGrantExpiresAt: number;
}>> {
  const rawResult = await session.query(`
SELECT
  upload_intent_id::text AS "uploadIntentId",
  environment::text AS environment,
  quarantine_pathname AS pathname
FROM public.workshop_image_upload_intents
ORDER BY upload_intent_id
`);
  const raw = Object.freeze(rawResult.rows.map((row) => (
    Object.freeze(legacyRawRowSchema.parse(row))
  )));
  if (raw.some(({ environment }) => environment !== target.environment)) {
    fail('LEGACY_RAW_ENVIRONMENT_MISMATCH');
  }

  const uploadGrantExpiresAt = await readWorkshopRebaselineUploadGrantExpiresAt(
    session,
  );

  const gcResult = await session.query(`
SELECT object.private_object_id::text AS "privateObjectId"
FROM public.workshop_private_image_objects AS object
WHERE NOT (
    object.state = 'active'
    AND (
      EXISTS (
        SELECT 1
        FROM public.workshop_draft_private_image_references AS reference
        WHERE reference.private_object_id = object.private_object_id
      )
      OR EXISTS (
        SELECT 1
        FROM public.workshop_submission_private_image_references AS reference
        WHERE reference.private_object_id = object.private_object_id
      )
    )
  )
  AND NOT (
    object.state = 'deleted'
    OR (object.state = 'abandoned' AND object.reconciled_at IS NOT NULL)
  )
ORDER BY object.private_object_id
`);
  const gcPrivateObjectIds = Object.freeze(gcResult.rows.map(
    (row) => legacyGcObjectRowSchema.parse(row).privateObjectId,
  ));
  return Object.freeze({ raw, gcPrivateObjectIds, uploadGrantExpiresAt });
}

async function waitUntilLegacyUploadGrantExpiry(
  expiresAt: number,
  label: string,
): Promise<void> {
  const deadline = expiresAt + 5_000;
  if (deadline - Date.now() > 10 * 60_000 + 10_000) {
    fail('UPLOAD_GRANT_EXPIRY_EXCEEDS_CONTRACT');
  }
  let nextProgressAt = Date.now();
  while (Date.now() < deadline) {
    if (Date.now() >= nextProgressAt) {
      const remainingSeconds = Math.ceil((deadline - Date.now()) / 1_000);
      process.stderr.write(
        `Workshop ${label} is draining upload grants (${remainingSeconds}s remaining).\n`,
      );
      nextProgressAt = Date.now() + 30_000;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, Math.min(
      5_000,
      Math.max(1, deadline - Date.now()),
    )));
  }
}

async function createLegacyAssetRebaselineStaging(
  session: OperatorSession,
  source: Readonly<{
    raw: readonly LegacyRawRow[];
    gcPrivateObjectIds: readonly string[];
  }>,
): Promise<void> {
  await session.query(`
CREATE TEMPORARY TABLE workshop_asset_rebaseline_raw_absence (
  upload_intent_id uuid PRIMARY KEY,
  environment workshop_blob_environment NOT NULL,
  pathname text NOT NULL,
  UNIQUE (environment, pathname)
)
`);
  await session.query(`
INSERT INTO pg_temp.workshop_asset_rebaseline_raw_absence (
  upload_intent_id,
  environment,
  pathname
)
SELECT
  staged.upload_intent_id::uuid,
  staged.environment::workshop_blob_environment,
  staged.pathname
FROM jsonb_to_recordset($1::jsonb) AS staged(
  upload_intent_id text,
  environment text,
  pathname text
)
`, [JSON.stringify(source.raw.map(({ uploadIntentId, environment, pathname }) => ({
    upload_intent_id: uploadIntentId,
    environment,
    pathname,
  })))]);
  await session.query(`
CREATE TEMPORARY TABLE workshop_asset_rebaseline_gc_outbox (
  private_object_id uuid PRIMARY KEY,
  outbox_id uuid NOT NULL UNIQUE
)
`);
  await session.query(`
INSERT INTO pg_temp.workshop_asset_rebaseline_gc_outbox (
  private_object_id,
  outbox_id
)
SELECT staged.private_object_id::uuid, staged.outbox_id::uuid
FROM jsonb_to_recordset($1::jsonb) AS staged(
  private_object_id text,
  outbox_id text
)
`, [JSON.stringify(source.gcPrivateObjectIds.map((privateObjectId) => ({
    private_object_id: privateObjectId,
    outbox_id: uuidV7(),
  })))]);
}

async function dropLegacyAssetRebaselineStaging(
  session: OperatorSession,
): Promise<void> {
  await session.query(`
DROP TABLE IF EXISTS pg_temp.workshop_asset_rebaseline_gc_outbox;
DROP TABLE IF EXISTS pg_temp.workshop_asset_rebaseline_raw_absence
`);
}

async function readTableNames(session: OperatorSession): Promise<readonly string[]> {
  const result = await session.query(`
SELECT relation.relname AS "tableName"
FROM pg_catalog.pg_class AS relation
INNER JOIN pg_catalog.pg_namespace AS namespace
  ON namespace.oid = relation.relnamespace
WHERE namespace.nspname = 'public'
  AND relation.relkind IN ('r', 'p')
  AND relation.relname LIKE 'workshop\\_%' ESCAPE '\\'
ORDER BY relation.relname
`);
  return Object.freeze(result.rows.map(
    (row) => tableRowSchema.parse(row).tableName,
  ));
}

async function assertAdjacentQuiescence(
  session: OperatorSession,
  input: WorkshopRebaselineOperatorInput,
  control: WorkshopRebaselineControl,
  allowedLegacyRawKeys: ReadonlySet<string> = new Set(),
): Promise<WorkshopRebaselineCloudflareEvidence> {
  const activity = activityRowSchema.parse(await singleRow(session, `
SELECT
  count(*) FILTER (WHERE state <> 'idle')::text AS "nonIdleClientConnections",
  count(*) FILTER (WHERE xact_start IS NOT NULL)::text AS "openTransactions"
FROM pg_catalog.pg_stat_activity
WHERE datname = current_database()
  AND pid <> pg_backend_pid()
  AND backend_type = 'client backend'
`));
  const cloudflare = await readWorkshopRebaselineCloudflareEvidence(
    input.contract,
    {
      accountId: input.cloudflare.accountId,
      apiToken: input.cloudflare.apiToken,
    },
  );
  if (
    Number(activity.nonIdleClientConnections) !== 0
    || Number(activity.openTransactions) !== 0
    || cloudflare.activeWorkflowCount !== 0
  ) fail('WRITE_FENCE_QUIESCENCE_UNVERIFIED');
  if (
    !inventoryIsAuthorizedSubset(
      cloudflare.buckets.public,
      control.initialStorage.public,
    )
    || !inventoryIsAuthorizedSubset(
      cloudflare.buckets.private,
      control.initialStorage.private,
      new Map([
        [control.r2WriteProbeKey, workshopRebaselineR2ProbeByteLength],
        ...cloudflare.buckets.private.objects.flatMap(({ key, size }) => (
          allowedLegacyRawKeys.has(key) ? [[key, size] as const] : []
        )),
      ]),
    )
  ) fail('R2_INVENTORY_CHANGED_AFTER_FENCE');
  return cloudflare;
}

async function purgeR2(
  session: OperatorSession,
  input: WorkshopRebaselineOperatorInput,
  control: WorkshopRebaselineControl,
): Promise<Readonly<{
  control: WorkshopRebaselineControl;
  publicDeletedObjectCount: number;
  privateDeletedObjectCount: number;
}>> {
  if (
    control.phase !== 'fenced'
    && control.phase !== 'preparing-fence'
  ) {
    const evidence = await readWorkshopRebaselineCloudflareEvidence(
      input.contract,
      {
        accountId: input.cloudflare.accountId,
        apiToken: input.cloudflare.apiToken,
      },
    );
    if (
      evidence.buckets.public.objectCount !== 0
      || evidence.buckets.private.objectCount !== 0
    ) fail('R2_EXPECTED_EMPTY_FOR_RESUME', true);
    return Object.freeze({
      control,
      publicDeletedObjectCount: 0,
      privateDeletedObjectCount: 0,
    });
  }

  const database = await readResetState(session);
  const uploadGrantExpiresAt = database.workshopObjectCount === 0
    ? 0
    : await readWorkshopRebaselineUploadGrantExpiresAt(session);
  await waitUntilLegacyUploadGrantExpiry(
    uploadGrantExpiresAt,
    'rebaseline write fence',
  );
  await probeWorkshopRebaselineCloudflareBucketWrite({
    accountId: input.cloudflare.accountId,
    apiToken: input.cloudflare.apiToken,
    bucketName: input.contract.privateBucketName,
    objectKey: control.r2WriteProbeKey,
    byteLength: workshopRebaselineR2ProbeByteLength,
  });
  const adjacent = await assertAdjacentQuiescence(session, input, control);
  const publicDeletion = await deleteWorkshopRebaselineCloudflareBucketObjects({
    accountId: input.cloudflare.accountId,
    apiToken: input.cloudflare.apiToken,
    inventory: adjacent.buckets.public,
  });
  const privateDeletion = await deleteWorkshopRebaselineCloudflareBucketObjects({
    accountId: input.cloudflare.accountId,
    apiToken: input.cloudflare.apiToken,
    inventory: adjacent.buckets.private,
  });
  const after = await readWorkshopRebaselineCloudflareEvidence(
    input.contract,
    {
      accountId: input.cloudflare.accountId,
      apiToken: input.cloudflare.apiToken,
    },
  );
  if (
    after.buckets.public.objectCount !== 0
    || after.buckets.private.objectCount !== 0
  ) fail('R2_PURGE_POSTCONDITION_FAILED', true);
  return Object.freeze({
    control: await updateWorkshopRebaselineControlPhase(
      session,
      control,
      'r2-empty',
    ),
    publicDeletedObjectCount: publicDeletion.deletedObjectCount,
    privateDeletedObjectCount: privateDeletion.deletedObjectCount,
  });
}

function exactJournalRows(
  actual: readonly FullRecordedMigrationJournalRow[],
  expected: readonly FullRecordedMigrationJournalRow[],
): boolean {
  return JSON.stringify(actual.map(({ id, hash, createdAt }) => ({
    id,
    hash,
    createdAt,
  }))) === JSON.stringify(expected.map(({ id, hash, createdAt }) => ({
    id,
    hash,
    createdAt,
  })));
}

function isTargetJournalPrefix(
  actual: readonly FullRecordedMigrationJournalRow[],
  target: readonly FullRecordedMigrationJournalRow[],
): boolean {
  return actual.length < target.length && exactJournalRows(
    actual,
    target.slice(0, actual.length),
  );
}

async function readResetState(session: OperatorSession) {
  const state = resetStateSchema.parse(await singleRow(session, `
SELECT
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
    ) AS objects
  ) AS "workshopObjectCount",
  to_regclass('drizzle.__workshop_migrations') IS NOT NULL AS "journalExists"
`));
  const journalRows = state.journalExists
    ? (await session.query(workshopMigrationJournalSql)).rows.map((row) => {
        const parsed = z.object({
          id: z.string(),
          hash: z.string(),
          createdAt: z.string(),
        }).strict().parse(row);
        return Object.freeze(parsed) as FullRecordedMigrationJournalRow;
      })
    : [];
  return Object.freeze({
    workshopObjectCount: Number(state.workshopObjectCount),
    journalRows: Object.freeze(journalRows),
  });
}

export const workshopRebaselineDatabaseResetSql = `
DO $workshop_rebaseline_reset$
DECLARE
  object_row record;
BEGIN
  FOR object_row IN
    SELECT namespace.nspname, relation.relname, relation.relkind
    FROM pg_catalog.pg_class AS relation
    INNER JOIN pg_catalog.pg_namespace AS namespace
      ON namespace.oid = relation.relnamespace
    WHERE namespace.nspname = 'public'
      AND relation.relname LIKE 'workshop\\_%' ESCAPE '\\'
      AND relation.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
    ORDER BY CASE relation.relkind
      WHEN 'v' THEN 1 WHEN 'm' THEN 2 WHEN 'f' THEN 3
      WHEN 'r' THEN 4 WHEN 'p' THEN 4 WHEN 'S' THEN 5 ELSE 6 END,
      relation.relname
  LOOP
    EXECUTE CASE object_row.relkind
      WHEN 'v' THEN format(
        'DROP VIEW IF EXISTS %I.%I CASCADE',
        object_row.nspname, object_row.relname
      )
      WHEN 'm' THEN format(
        'DROP MATERIALIZED VIEW IF EXISTS %I.%I CASCADE',
        object_row.nspname, object_row.relname
      )
      WHEN 'f' THEN format(
        'DROP FOREIGN TABLE IF EXISTS %I.%I CASCADE',
        object_row.nspname, object_row.relname
      )
      WHEN 'S' THEN format(
        'DROP SEQUENCE IF EXISTS %I.%I CASCADE',
        object_row.nspname, object_row.relname
      )
      ELSE format(
        'DROP TABLE IF EXISTS %I.%I CASCADE',
        object_row.nspname, object_row.relname
      )
    END;
  END LOOP;

  FOR object_row IN
    SELECT
      namespace.nspname,
      function.proname,
      function.prokind,
      pg_catalog.pg_get_function_identity_arguments(function.oid) AS arguments
    FROM pg_catalog.pg_proc AS function
    INNER JOIN pg_catalog.pg_namespace AS namespace
      ON namespace.oid = function.pronamespace
    WHERE namespace.nspname = 'public'
      AND function.proname LIKE 'workshop\\_%' ESCAPE '\\'
    ORDER BY function.proname, function.oid
  LOOP
    EXECUTE format(
      CASE object_row.prokind
        WHEN 'p' THEN 'DROP PROCEDURE IF EXISTS %I.%I(%s) CASCADE'
        WHEN 'a' THEN 'DROP AGGREGATE IF EXISTS %I.%I(%s) CASCADE'
        ELSE 'DROP FUNCTION IF EXISTS %I.%I(%s) CASCADE'
      END,
      object_row.nspname,
      object_row.proname,
      object_row.arguments
    );
  END LOOP;

  FOR object_row IN
    SELECT namespace.nspname, type.typname, type.typtype
    FROM pg_catalog.pg_type AS type
    INNER JOIN pg_catalog.pg_namespace AS namespace
      ON namespace.oid = type.typnamespace
    WHERE namespace.nspname = 'public'
      AND type.typname LIKE 'workshop\\_%' ESCAPE '\\'
    ORDER BY type.typname
  LOOP
    EXECUTE format(
      CASE object_row.typtype
        WHEN 'd' THEN 'DROP DOMAIN IF EXISTS %I.%I CASCADE'
        ELSE 'DROP TYPE IF EXISTS %I.%I CASCADE'
      END,
      object_row.nspname,
      object_row.typname
    );
  END LOOP;
END
$workshop_rebaseline_reset$;
DROP SCHEMA IF EXISTS drizzle CASCADE;
`;

async function resetWorkshopDatabase(session: OperatorSession): Promise<void> {
  await withWorkshopRebaselineTransaction(
    session,
    { code: 'DATABASE_RESET_FAILED', mutationPerformed: true },
    async () => {
    await session.query(`
SELECT
  set_config('lock_timeout', '5s', true),
  set_config('statement_timeout', '5min', true),
  set_config('idle_in_transaction_session_timeout', '30s', true),
  set_config('transaction_timeout', '15min', true)
`);
    await session.query(workshopRebaselineDatabaseResetSql);
    const state = await readResetState(session);
    if (state.workshopObjectCount !== 0 || state.journalRows.length !== 0) {
      fail('DATABASE_RESET_POSTCONDITION_FAILED', true);
    }
    },
  );
}

async function applyAndVerifyTargetMigrations(
  session: OperatorSession,
  input: WorkshopRebaselineOperatorInput,
): Promise<Readonly<{
  firstMigrationApplyCount: number;
  secondMigrationApplyCount: number;
  journalEntryCount: number;
  catalogTableCount: number;
  catalogManifestSha256: string;
}>> {
  const plan = readWorkshopMigrationPlan();
  const first = await runWorkshopMigrations(session, {
    expectedDatabaseName: input.target.databaseName,
    plan,
  });
  const second = await runWorkshopMigrations(session, {
    expectedDatabaseName: input.target.databaseName,
    plan,
  });
  const [catalog, preflight] = await Promise.all([
    readWorkshopRemoteCatalogSnapshotDuringRebaseline(session),
    readWorkshopRemoteDatabasePreflight(session, {
      target: input.target.environment,
      expectedDatabaseName: input.target.databaseName,
      providerProjectId: input.target.neonProjectId,
    }),
  ]);
  const finalState = await readResetState(session);
  if (!exactJournalRows(
    finalState.journalRows,
    input.database.targetJournalRows,
  )) fail('DATABASE_TARGET_JOURNAL_MISMATCH', true);
  if (
    first.applied.length + first.alreadyAppliedCount
      !== input.database.targetJournalRows.length
  ) fail('DATABASE_FIRST_MIGRATION_APPLY_INVALID', true);
  if (
    second.applied.length !== 0
    || second.alreadyAppliedCount !== input.database.targetJournalRows.length
  ) fail('DATABASE_SECOND_MIGRATION_APPLY_NOT_IDEMPOTENT', true);
  if (
    catalog.manifestSha256
      !== input.database.targetRuntimeCatalogManifestSha256
  ) fail('DATABASE_RUNTIME_CATALOG_MANIFEST_MISMATCH', true);
  if (!catalog.ownershipPolicySafe) {
    fail('DATABASE_CATALOG_SECURITY_POLICY_FAILED', true);
  }
  if (catalog.summary.tables.count !== input.database.targetCatalogTableCount) {
    fail('DATABASE_TARGET_TABLE_COUNT_MISMATCH', true);
  }
  if (!preflight.data.serverVersionNum.startsWith('17')) {
    fail('DATABASE_POSTGRES_MAJOR_MISMATCH', true);
  }
  return Object.freeze({
    firstMigrationApplyCount: first.applied.length,
    secondMigrationApplyCount: second.applied.length,
    journalEntryCount: finalState.journalRows.length,
    catalogTableCount: catalog.summary.tables.count,
    catalogManifestSha256: catalog.manifestSha256,
  });
}

async function baselineDatabase(
  session: OperatorSession,
  input: WorkshopRebaselineOperatorInput,
  control: WorkshopRebaselineControl,
): Promise<Readonly<{
  control: WorkshopRebaselineControl;
  destructiveResetPerformed: boolean;
  firstMigrationApplyCount: number;
  secondMigrationApplyCount: number;
  journalEntryCount: number;
  catalogTableCount: number;
  catalogManifestSha256: string;
}>> {
  const r2 = await readWorkshopRebaselineCloudflareEvidence(
    input.contract,
    {
      accountId: input.cloudflare.accountId,
      apiToken: input.cloudflare.apiToken,
    },
  );
  if (r2.buckets.public.objectCount !== 0 || r2.buckets.private.objectCount !== 0) {
    fail('DATABASE_RESET_REQUIRES_EMPTY_R2', true);
  }

  let nextControl = control;
  const state = await readResetState(session);
  const isTarget = exactJournalRows(
    state.journalRows,
    input.database.targetJournalRows,
  );
  const canResumeMigration = state.workshopObjectCount === 0
    && state.journalRows.length === 0
    || isTargetJournalPrefix(
      state.journalRows,
      input.database.targetJournalRows,
    );
  let destructiveResetPerformed = false;
  if (input.database.destructiveResetRequired) {
    nextControl = await updateWorkshopRebaselineControlPhase(
      session,
      nextControl,
      'database-reset',
    );
    await resetWorkshopDatabase(session);
    destructiveResetPerformed = true;
  } else if (!isTarget && !canResumeMigration) {
    fail('DATABASE_INTERMEDIATE_STATE_UNSAFE', true);
  }

  const migration = await applyAndVerifyTargetMigrations(session, input);

  nextControl = await updateWorkshopRebaselineControlPhase(
    session,
    nextControl,
    'database-baselined',
  );
  return Object.freeze({
    control: nextControl,
    destructiveResetPerformed,
    ...migration,
  });
}

async function installRegistryWriteGuards(
  session: OperatorSession,
): Promise<void> {
  const tableNames = await readTableNames(session);
  const protectedTables = tableNames.filter(
    (table) => !registryWritableTables.has(table),
  );
  if (
    tableNames.length === 0
    || workshopRebaselineRegistryTableNames.some(
      (table) => !tableNames.includes(table),
    )
  ) fail('REGISTRY_WRITE_GUARD_TABLE_CATALOG_INVALID', true);

  await session.query(workshopRebaselineRejectMutationFunctionSql);
  for (const table of protectedTables) {
    const statements = workshopRebaselineWriteGuardSql(table);
    for (const statement of statements) await session.query(statement);
  }
  const fence = await readFenceState(session);
  if (
    !fence.guardFunctionExists
    || Number(fence.guardTriggerCount) !== protectedTables.length * 2
  ) fail('REGISTRY_WRITE_GUARDS_UNVERIFIED', true);
}

export const workshopRebaselineRejectMutationFunctionSql = `
CREATE OR REPLACE FUNCTION workshop_rebaseline.reject_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $workshop_rebaseline_guard$
BEGIN
  RAISE EXCEPTION 'Workshop rebaseline write fence is active'
    USING ERRCODE = '55000';
END
$workshop_rebaseline_guard$
`;

export function workshopRebaselineWriteGuardSql(
  table: string,
): readonly string[] {
  const quoted = `public."${tableNameSchema.parse(table)}"`;
  return Object.freeze([
    `DROP TRIGGER IF EXISTS workshop_rebaseline_dml_fence ON ${quoted}`,
    `DROP TRIGGER IF EXISTS workshop_rebaseline_truncate_fence ON ${quoted}`,
    `
CREATE TRIGGER workshop_rebaseline_dml_fence
BEFORE INSERT OR UPDATE OR DELETE ON ${quoted}
FOR EACH STATEMENT
EXECUTE FUNCTION workshop_rebaseline.reject_mutation()
`,
    `
CREATE TRIGGER workshop_rebaseline_truncate_fence
BEFORE TRUNCATE ON ${quoted}
FOR EACH STATEMENT
EXECUTE FUNCTION workshop_rebaseline.reject_mutation()
`,
  ]);
}

async function publishEmptyRegistry(
  session: OperatorSession,
  input: WorkshopRebaselineOperatorInput,
  control: WorkshopRebaselineControl,
): Promise<Readonly<{
  control: WorkshopRebaselineControl;
  publicationAction: string;
}>> {
  let nextControl = await updateWorkshopRebaselineControlPhase(
    session,
    control,
    'registry-write-window',
  );
  await installRegistryWriteGuards(session);
  const hook = await withWorkshopRebaselineStage({
    code: 'EMPTY_REGISTRY_PUBLICATION_FAILED',
    mutationPerformed: true,
  }, () => prepareWorkshopRegistryDeploymentHook({
    accountId: input.cloudflare.accountId,
    apiToken: input.cloudflare.apiToken,
    target: input.target.environment,
  }));
  await runWorkshopRegistryPublicationWindow({
    openWriteWindow: async () => {
      await alterDatabaseReadOnly(session, input.target, false);
      await terminateOtherDatabaseClients(session);
      await verifyFreshConnectionReadOnly(input, 'off', true);
    },
    publishReconciliation: hook.publish,
    waitForCertification: () => waitForPublishedRegistry(session, input),
    restoreReadOnlyFence: async () => {
      await alterDatabaseReadOnly(session, input.target, true);
      await terminateOtherDatabaseClients(session);
      await verifyFreshConnectionReadOnly(input, 'on');
    },
  });
  nextControl = await updateWorkshopRebaselineControlPhase(
    session,
    nextControl,
    'registry-rebuilt',
  );
  return Object.freeze({
    control: nextControl,
    publicationAction: 'card_manifests_changed',
  });
}

async function waitForPublishedRegistry(
  session: OperatorSession,
  input: WorkshopRebaselineOperatorInput,
): Promise<void> {
  const deadline = Date.now() + registryPublicationTimeoutMilliseconds;
  while (Date.now() < deadline) {
    try {
      await certifyRegistry(session, input);
      return;
    } catch (error) {
      if (
        !(error instanceof WorkshopRebaselineError)
        || error.code !== 'EMPTY_REGISTRY_CERTIFICATION_FAILED'
      ) throw error;
    }
    await new Promise<void>((resolve) => {
      setTimeout(resolve, registryPublicationPollMilliseconds);
    });
  }
  fail('EMPTY_REGISTRY_PUBLICATION_TIMEOUT', true);
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

async function fetchProbe(
  url: string,
  input: Readonly<{
    expectedStatus: number;
    authorization?: string;
    maxBodyBytes?: number;
  }>,
): Promise<Readonly<{ status: number; bytes: Uint8Array }>> {
  const response = await fetch(url, {
    headers: {
      Accept: 'application/json',
      ...(input.authorization === undefined
        ? {}
        : { Authorization: input.authorization }),
    },
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status !== input.expectedStatus || response.redirected) {
    let cancellationError: unknown;
    try {
      await response.body?.cancel();
    } catch (error) {
      cancellationError = error;
    }
    if (cancellationError !== undefined) {
      throwWorkshopRebaselineOperationError(
        new WorkshopRebaselineError({
          code: 'REMOTE_RUNTIME_PROBE_FAILED',
          stage: 'REMOTE_RUNTIME_PROBE_FAILED',
          mutationPerformed: true,
        }),
        [cancellationError],
        {
          code: 'REMOTE_RUNTIME_PROBE_FAILED',
          mutationPerformed: true,
        },
      );
    }
    fail('REMOTE_RUNTIME_PROBE_FAILED', true);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > (input.maxBodyBytes ?? 2 * 1024 * 1024)) {
    fail('REMOTE_RUNTIME_PROBE_BODY_EXCEEDED', true);
  }
  return Object.freeze({ status: response.status, bytes });
}

async function certifyRegistry(
  session: OperatorSession,
  input: WorkshopRebaselineOperatorInput,
): Promise<Readonly<{
  publicObjectCount: number;
  privateObjectCount: number;
}>> {
  const [cloudflare, preflight] = await Promise.all([
    readWorkshopRebaselineCloudflareEvidence(input.contract, {
      accountId: input.cloudflare.accountId,
      apiToken: input.cloudflare.apiToken,
    }),
    readWorkshopRemoteDatabasePreflight(session, {
      target: input.target.environment,
      expectedDatabaseName: input.target.databaseName,
      providerProjectId: input.target.neonProjectId,
    }),
  ]);
  const database = await readWorkshopRebaselineDatabaseEvidence(
    session,
    preflight.data.rowCounts.map(({ table }) => table),
    input.target.environment,
  );
  const businessRows = preflight.data.rowCounts.reduce((total, row) => (
    total + (registryWritableTables.has(row.table) ? 0 : Number(row.count))
  ), 0);
  const publicKeys = cloudflare.buckets.public.objects.map(({ key }) => key);
  const privateKeys = cloudflare.buckets.private.objects.map(({ key }) => key);
  const publicAuthorized = new Set(database.authorizedObjects.public);
  const privateAuthorized = new Set([
    ...database.authorizedObjects.private,
    input.contract.registryPointerKey,
  ]);
  if (
    businessRows !== 0
    || database.nonTerminalWorkCount !== 0
    || database.registry.headCount !== 1
    || database.registry.snapshotCount !== 1
    || database.registry.descriptorCount !== 1
    || database.registry.indexObjectCount !== 1
    || database.registry.publicationRequestCount !== 1
    || publicKeys.length !== 1
    || !publicKeys[0]?.startsWith(input.contract.registryIndexPrefix)
    || privateKeys.length !== 1
    || privateKeys[0] !== input.contract.registryPointerKey
    || publicAuthorized.size !== 1
    || !publicAuthorized.has(publicKeys[0]!)
    || privateAuthorized.size !== 1
    || !privateAuthorized.has(input.contract.registryPointerKey)
  ) fail('EMPTY_REGISTRY_CERTIFICATION_FAILED', true);
  return Object.freeze({
    publicObjectCount: publicKeys.length,
    privateObjectCount: privateKeys.length,
  });
}

async function assertCompatibleWorkerDeployment(
  input: WorkshopRebaselineOperatorInput,
): Promise<void> {
  if (
    input.database.targetCatalogManifestSha256
      !== workshopDatabaseCatalogManifestSha256
    || input.database.targetRuntimeCatalogManifestSha256
      !== workshopDatabaseRuntimeCatalogManifestSha256
  ) fail('WORKER_COMPATIBILITY_TAG_CATALOG_DRIFTED', true);
  const cloudflare = await readWorkshopRebaselineCloudflareEvidence(
    input.contract,
    {
      accountId: input.cloudflare.accountId,
      apiToken: input.cloudflare.apiToken,
    },
  );
  if (!cloudflare.providerReadbackExact) {
    fail('WORKER_DEPLOYMENT_IDENTITY_CHANGED', true);
  }
  if (!cloudflare.deployment.compatible) {
    fail('COMPATIBLE_WORKER_DEPLOYMENT_REQUIRED', true);
  }
}

async function runRuntimeProbes(
  input: WorkshopRebaselineOperatorInput,
): Promise<WorkshopRebaselineOperatorResult['probes']> {
  const origin = targetOrigins[input.target.environment];
  const readinessContract = workshopRebaselineReadinessContract(
    input.target.environment,
  );
  const readinessSecret = input.environment.DAOYUAN_PRODUCTION_READINESS_SECRET;
  if (
    readinessContract.credentialRequired
    && (typeof readinessSecret !== 'string' || readinessSecret.length === 0)
  ) {
    fail('READINESS_CREDENTIAL_UNAVAILABLE', true);
  }
  const readinessAuthorization = readinessContract.credentialRequired
    ? `Bearer ${readinessSecret}`
    : undefined;
  const [health, readiness, currentPointer, registry] = await Promise.all([
    fetchProbe(`${origin}/workshop/api/healthz`, { expectedStatus: 204 }),
    fetchProbe(`${origin}/workshop/api/readyz/registry`, {
      expectedStatus: readinessContract.expectedStatus,
      ...(readinessAuthorization === undefined
        ? {}
        : { authorization: readinessAuthorization }),
    }),
    fetchProbe(`${origin}/${input.contract.registryPointerKey}`, {
      expectedStatus: 200,
      maxBodyBytes: 64 * 1024,
    }),
    fetchProbe(`${origin}/workshop/api/registry/packages`, {
      expectedStatus: 200,
      maxBodyBytes: 2 * 1024 * 1024,
    }),
  ]);
  if (
    currentPointer.bytes.byteLength === 0
    || registry.bytes.byteLength === 0
    || sha256(currentPointer.bytes) === sha256(new Uint8Array())
  ) fail('REMOTE_REGISTRY_READ_PROBE_INVALID', true);
  return Object.freeze({
    healthStatus: health.status,
    readinessStatus: readiness.status,
    currentPointerStatus: currentPointer.status,
    registryStatus: registry.status,
  });
}

async function releaseFence(
  session: OperatorSession,
  input: WorkshopRebaselineOperatorInput,
  verifyGuards = true,
): Promise<void> {
  const fence = await readFenceState(session);
  if (fence.databaseDefaultReadOnly !== 'on') {
    fail('FENCE_RELEASE_REQUIRES_READ_ONLY_DATABASE', true);
  }
  const control = await readWorkshopRebaselineControl(session);
  if (control === null) fail('FENCE_RELEASE_CONTROL_MISSING', true);

  let releaseFailure: unknown;
  try {
    await alterDatabaseReadOnly(session, input.target, false);
    await terminateOtherDatabaseClients(session);
    await verifyFreshConnectionReadOnly(input, 'off', verifyGuards);
    await dropWorkshopRebaselineControlState(session);
  } catch (error) {
    releaseFailure = error;
  }
  if (releaseFailure === undefined) return;

  let refenceFailure: unknown;
  try {
    await alterDatabaseReadOnly(session, input.target, true);
    await terminateOtherDatabaseClients(session);
    await verifyFreshConnectionReadOnly(input, 'on');
  } catch (error) {
    refenceFailure = error;
  }
  if (refenceFailure !== undefined) {
    throwWorkshopRebaselineOperationError(
      refenceFailure,
      [releaseFailure],
      {
        code: 'FENCE_RELEASE_REFENCE_FAILED',
        mutationPerformed: true,
      },
    );
  }
  throwWorkshopRebaselineOperationError(releaseFailure, [], {
    code: 'FENCE_RELEASE_FAILED',
    mutationPerformed: true,
  });
}

export async function executeWorkshopAssetInPlaceRebaseline(
  input: WorkshopRebaselineOperatorInput,
): Promise<WorkshopRebaselineOperatorResult> {
  const r2Credentials = Object.freeze({
    accessKeyId: requiredOperatorEnvironmentValue(
      input,
      'DAOYUAN_WORKSHOP_R2_ACCESS_KEY_ID',
    ),
    secretAccessKey: requiredOperatorEnvironmentValue(
      input,
      'DAOYUAN_WORKSHOP_R2_SECRET_ACCESS_KEY',
    ),
  });
  const session = adaptPoolClient(input.database.client);
  let mutationPerformed = false;
  try {
    return await withOperatorLock(
      session,
      () => mutationPerformed,
      async () => {
        await setOperatorSessionWritable(session);
        const prepared = await prepareOperatorControl(
          session,
          input,
          'asset-in-place',
        );
        let { control } = prepared;
        mutationPerformed = true;
        control = await ensureReadOnlyFence(session, input, control);

        const starting = await readResetState(session);
        const startsAtTarget = exactJournalRows(
          starting.journalRows,
          input.database.targetJournalRows,
        );
        const startsAtAssetSource = starting.journalRows.length
            === input.database.targetJournalRows.length - 1
          && exactJournalRows(
            starting.journalRows,
            input.database.targetJournalRows.slice(0, -1),
          );
        const finalMigration = readWorkshopMigrationPlan().at(-1);
        if (
          finalMigration?.phase !== 'rebaseline'
          || (!startsAtTarget && !startsAtAssetSource)
        ) {
          fail('ASSET_REBASELINE_LINEAGE_UNSAFE', true);
        }
        if (
          startsAtTarget
          && !prepared.resumed
          && control.assetRawObjectKeys === null
        ) {
          control = await recordWorkshopRebaselineAssetRawObjectKeys(
            session,
            control,
            [],
          );
        }

        let rawDeletedObjectCount = 0;
        let storage: WorkshopRebaselineCloudflareEvidence;
        let migration: Awaited<ReturnType<
          typeof applyAndVerifyTargetMigrations
        >> | undefined;
        if (startsAtAssetSource) {
          const source = await readLegacyAssetRebaselineSource(
            session,
            input.target,
          );
          await waitUntilLegacyUploadGrantExpiry(
            source.uploadGrantExpiresAt,
            'asset rebaseline',
          );
          const rawKeys = Object.freeze([...new Set(source.raw.map(
            ({ pathname }) => pathname,
          ))].sort());
          control = await recordWorkshopRebaselineAssetRawObjectKeys(
            session,
            control,
            rawKeys,
          );
          await assertAdjacentQuiescence(
            session,
            input,
            control,
            new Set(rawKeys),
          );
          rawDeletedObjectCount = (
            await deleteWorkshopRebaselineLegacyRawObjectsAndVerifyAbsent({
              accountId: input.cloudflare.accountId,
              apiToken: input.cloudflare.apiToken,
              ...r2Credentials,
              bucketName: input.contract.privateBucketName,
              objectKeys: rawKeys,
            })
          ).deletedObjectCount;
          storage = await readAndAssertAssetRetainedStorage(input, control);

          let migrationFailure: unknown;
          try {
            await createLegacyAssetRebaselineStaging(session, source);
            migration = await applyAndVerifyTargetMigrations(session, input);
          } catch (error) {
            migrationFailure = error;
          }
          let stagingCleanupFailure: unknown;
          try {
            await dropLegacyAssetRebaselineStaging(session);
          } catch (error) {
            stagingCleanupFailure = error;
          }
          throwWorkshopRebaselineOperationError(
            migrationFailure,
            stagingCleanupFailure === undefined
              ? []
              : [stagingCleanupFailure],
            {
              code: 'ASSET_REBASELINE_MIGRATION_FAILED',
              mutationPerformed: true,
            },
          );
          if (migration === undefined) {
            fail('ASSET_REBASELINE_MIGRATION_FAILED', true);
          }
        } else {
          requireWorkshopRebaselineAssetRawObjectKeys(control);
          storage = await readAndAssertAssetRetainedStorage(input, control);
          migration = await applyAndVerifyTargetMigrations(session, input);
        }

        control = await updateWorkshopRebaselineControlPhase(
          session,
          control,
          'database-baselined',
        );
        await assertCompatibleWorkerDeployment(input);
        const probes = await runRuntimeProbes(input);
        control = await updateWorkshopRebaselineControlPhase(
          session,
          control,
          'verified',
        );
        storage = await readAndAssertAssetRetainedStorage(input, control);
        await releaseFence(session, input, false);
        return Object.freeze({
          schemaVersion: 1,
          environment: input.target.environment,
          operationId: control.operationId,
          resumed: prepared.resumed,
          mutationPerformed,
          storage: Object.freeze({
            publicDeletedObjectCount: 0,
            privateDeletedObjectCount: rawDeletedObjectCount,
            publicInitialInventorySha256:
              control.initialStorage.public.inventorySha256,
            privateInitialInventorySha256:
              control.initialStorage.private.inventorySha256,
            verifiedEmptyBeforeDatabaseReset: false,
          }),
          database: Object.freeze({
            destructiveResetPerformed: false,
            ...migration,
          }),
          registry: Object.freeze({
            publicationAction: 'preserved',
            publicObjectCount: storage.buckets.public.objectCount,
            privateObjectCount: storage.buckets.private.objectCount,
          }),
          probes,
          fenceReleased: true,
        });
      },
    );
  } catch (error) {
    throw wrapWorkshopRebaselineError(error, {
      code: 'ASSET_REBASELINE_APPLY_FAILED',
      stage: 'ASSET_REBASELINE_APPLY',
      mutationPerformed,
    });
  }
}

export async function executeWorkshopRebaseline(
  input: WorkshopRebaselineOperatorInput,
): Promise<WorkshopRebaselineOperatorResult> {
  const session = adaptPoolClient(input.database.client);
  let mutationPerformed = false;
  try {
    return await withOperatorLock(
      session,
      () => mutationPerformed,
      async () => {
    await setOperatorSessionWritable(session);
    const prepared = await prepareOperatorControl(
      session,
      input,
      'destructive-reset',
    );
    let { control } = prepared;
    const { resumed } = prepared;
    mutationPerformed = true;
    control = await ensureReadOnlyFence(session, input, control);

    const startingDatabase = await readResetState(session);
    const startingCloudflare = await readWorkshopRebaselineCloudflareEvidence(
      input.contract,
      {
        accountId: input.cloudflare.accountId,
        apiToken: input.cloudflare.apiToken,
      },
    );
    const startsAtTarget = exactJournalRows(
      startingDatabase.journalRows,
      input.database.targetJournalRows,
    );
    const startsWithMaterializedRegistry =
      startingCloudflare.buckets.public.objectCount > 0
      || startingCloudflare.buckets.private.objectCount > 0;
    const canResumeMaterializedRegistry =
      control.phase === 'registry-write-window'
      || control.phase === 'registry-rebuilt'
      || control.phase === 'verified';
    if (
      startsAtTarget
      && startsWithMaterializedRegistry
      && canResumeMaterializedRegistry
    ) {
      await assertCompatibleWorkerDeployment(input);
      const [registry, probes, catalog] = await Promise.all([
        certifyRegistry(session, input),
        runRuntimeProbes(input),
        readWorkshopRemoteCatalogSnapshotDuringRebaseline(session),
      ]);
      if (
        catalog.manifestSha256
          !== input.database.targetRuntimeCatalogManifestSha256
      ) fail('DATABASE_RUNTIME_CATALOG_MANIFEST_MISMATCH', true);
      if (!catalog.ownershipPolicySafe) {
        fail('DATABASE_CATALOG_SECURITY_POLICY_FAILED', true);
      }
      if (
        catalog.summary.tables.count !== input.database.targetCatalogTableCount
      ) fail('DATABASE_TARGET_TABLE_COUNT_MISMATCH', true);
      control = await updateWorkshopRebaselineControlPhase(
        session,
        control,
        'verified',
      );
      await releaseFence(session, input);
      return Object.freeze({
        schemaVersion: 1,
        environment: input.target.environment,
        operationId: control.operationId,
        resumed,
        mutationPerformed,
        storage: Object.freeze({
          publicDeletedObjectCount: 0,
          privateDeletedObjectCount: 0,
          publicInitialInventorySha256:
            control.initialStorage.public.inventorySha256,
          privateInitialInventorySha256:
            control.initialStorage.private.inventorySha256,
          verifiedEmptyBeforeDatabaseReset: true,
        }),
        database: Object.freeze({
          destructiveResetPerformed: false,
          firstMigrationApplyCount: 0,
          secondMigrationApplyCount: 0,
          journalEntryCount: startingDatabase.journalRows.length,
          catalogTableCount: catalog.summary.tables.count,
          catalogManifestSha256: catalog.manifestSha256,
        }),
        registry: Object.freeze({
          publicationAction: 'already-certified',
          publicObjectCount: registry.publicObjectCount,
          privateObjectCount: registry.privateObjectCount,
        }),
        probes,
        fenceReleased: true,
      });
    }

    const purge = await purgeR2(session, input, control);
    control = purge.control;
    const database = await baselineDatabase(session, input, control);
    control = database.control;
    await assertCompatibleWorkerDeployment(input);
    const registryPublication = await publishEmptyRegistry(
      session,
      input,
      control,
    );
    control = registryPublication.control;
    const registry = await certifyRegistry(session, input);
    const probes = await runRuntimeProbes(input);
    control = await updateWorkshopRebaselineControlPhase(
      session,
      control,
      'verified',
    );
    await releaseFence(session, input);

    return Object.freeze({
      schemaVersion: 1,
      environment: input.target.environment,
      operationId: control.operationId,
      resumed,
      mutationPerformed,
      storage: Object.freeze({
        publicDeletedObjectCount: purge.publicDeletedObjectCount,
        privateDeletedObjectCount: purge.privateDeletedObjectCount,
        publicInitialInventorySha256:
          control.initialStorage.public.inventorySha256,
        privateInitialInventorySha256:
          control.initialStorage.private.inventorySha256,
        verifiedEmptyBeforeDatabaseReset: true,
      }),
      database: Object.freeze({
        destructiveResetPerformed: database.destructiveResetPerformed,
        firstMigrationApplyCount: database.firstMigrationApplyCount,
        secondMigrationApplyCount: database.secondMigrationApplyCount,
        journalEntryCount: database.journalEntryCount,
        catalogTableCount: database.catalogTableCount,
        catalogManifestSha256: database.catalogManifestSha256,
      }),
      registry: Object.freeze({
        publicationAction: registryPublication.publicationAction,
        publicObjectCount: registry.publicObjectCount,
        privateObjectCount: registry.privateObjectCount,
      }),
      probes,
      fenceReleased: true,
    });
      },
    );
  } catch (error) {
    throw wrapWorkshopRebaselineError(error, {
      code: 'OPERATOR_APPLY_FAILED',
      stage: 'OPERATOR_APPLY',
      mutationPerformed,
    });
  }
}
