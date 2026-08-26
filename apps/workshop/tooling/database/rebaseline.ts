import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { neonConfig, Pool, type PoolClient } from '@neondatabase/serverless';
import { z } from 'zod';
import WebSocket from 'ws';

import { readCloudflareEnvironment } from '../environment/cloudflare-environment';
import { prepareWorkshopRegistryDeploymentHook } from '../deployment/registry-metadata-hook';
import { emptyCloudflareRegistryRebuildTableNames } from '../registry/empty-cloudflare-registry-rebuild';
import {
  createWorkshopCatalogManifest,
  normalizeWorkshopCatalogRuntimeOwnership,
} from '../testing/database-catalog';
import {
  workshopDatabaseCatalogManifestSha256,
  workshopDatabaseRuntimeCatalogManifestSha256,
} from './deployment-compatibility';
import {
  freezeWorkshopMigrationLineage,
  verifyPGliteCurrentLineage,
} from './current-lineage-verifier';
import { loadWorkshopMigrationConnection } from './drizzle-config';
import { readWorkshopMigrationPlan } from './migration-contract';
import {
  fingerprintRecordedMigrationJournal,
  workshopTargetIdentitySchema,
  workshopTargetIdentitySql,
  type FullRecordedMigrationJournalRow,
} from './migration-plumbing';
import { withNeonPoolClient } from './neon-pool-session';
import {
  readWorkshopRebaselineCloudflareContract,
  readWorkshopRebaselineCloudflareEvidence,
  workshopRebaselineCloudflareRetainedInventoryIsExact,
  type WorkshopRebaselineCloudflareBucketInventory,
  type WorkshopRebaselineCloudflareContract,
  type WorkshopRebaselineCloudflareEvidence,
  type WorkshopRebaselineCloudflareObject,
} from './rebaseline-cloudflare';
import {
  assertWorkshopRebaselineControlTarget,
  inventoryIsAuthorizedSubset,
  readWorkshopRebaselineControl,
  workshopRebaselineR2ProbeByteLength,
} from './rebaseline-control';
import {
  counterpartEnvironment,
  createWorkshopRebaselineApplySequence,
  createWorkshopRebaselineFailureBoundaries,
  evaluateWorkshopRebaselineGates,
  parseWorkshopRebaselineArguments,
  workshopRebaselineReadinessContract,
  workshopRebaselineEnvironmentVariables,
  type WorkshopRebaselineTarget,
} from './rebaseline-contract';
import { readWorkshopRebaselineDatabaseEvidence } from './rebaseline-database-evidence';
import { readWorkshopRebaselineNeonConnectionIdentity } from './rebaseline-neon';
import {
  executeWorkshopAssetInPlaceRebaseline,
  executeWorkshopRebaseline,
  readWorkshopRebaselineFenceEvidence,
  workshopRebaselineOperatorFailure,
} from './rebaseline-operator';
import {
  formatWorkshopRebaselineFailure,
  projectWorkshopRebaselineError,
  withWorkshopRebaselineStage,
  WorkshopRebaselineError,
  wrapWorkshopRebaselineError,
} from './rebaseline-errors';
import {
  readWorkshopRemoteCatalogSnapshotDuringRebaseline,
} from './remote-catalog-verifier';
import { readWorkshopRemoteDatabasePreflight } from './remote-preflight';

const workshopRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const repositoryRoot = resolve(workshopRoot, '../..');
const execFileAsync = promisify(execFile);
const projectIdSchema = z.string().regex(/^[a-z0-9-]{1,60}$/u);
const accountIdSchema = z.string().regex(/^[a-f0-9]{32}$/u);
const targetOrigins = Object.freeze({
  preview: 'https://preview.daoyuan.mayuworld.com',
  production: 'https://daoyuan.mayuworld.com',
});

type DatabaseSession = Readonly<{
  query(
    text: string,
    values?: readonly unknown[],
  ): Promise<Readonly<{ rows: readonly unknown[] }>>;
}>;

type SafeInventorySummary = Readonly<{
  objectCount: number;
  totalBytes: number;
  inventorySha256: string;
}>;

type RuntimePreflightEvidence = Readonly<{
  origin: string;
  registryQueueConfigurationValid: boolean;
  registryQueueConfigurationFailureCode: string | null;
  healthStatus: number | null;
  healthFailureCode: string | null;
  readinessStatus: number | null;
  readinessFailureCode: string | null;
  readinessExpectedStatus: 204 | 404;
  readinessOverrideApplied: boolean;
  blockers: readonly string[];
}>;

async function evidenceStage<T>(
  code: string,
  action: () => T | Promise<T>,
): Promise<T> {
  return withWorkshopRebaselineStage({ code }, action);
}

function sha256(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}

function requiredEnvironmentValue(
  environment: Readonly<Record<string, string | undefined>>,
  name: string,
): string {
  const value = environment[name];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Workshop rebaseline environment is missing ${name}`);
  }
  return value;
}

function adaptPoolClient(client: PoolClient): DatabaseSession {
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

function parseSingleIdentity(rows: readonly unknown[]) {
  if (rows.length !== 1) {
    throw new Error('Workshop rebaseline database identity is incomplete');
  }
  return workshopTargetIdentitySchema.parse(rows[0]);
}

function stableInventory(
  objects: readonly WorkshopRebaselineCloudflareObject[],
): SafeInventorySummary {
  const stableObjects = [...objects]
    .sort((left, right) => left.key.localeCompare(right.key));
  const totalBytes = stableObjects.reduce(
    (total, object) => total + object.size,
    0,
  );
  if (!Number.isSafeInteger(totalBytes)) {
    throw new Error('Workshop rebaseline object inventory is unsafe');
  }
  return Object.freeze({
    objectCount: stableObjects.length,
    totalBytes,
    inventorySha256: sha256(JSON.stringify(stableObjects)),
  });
}

function safeBucketSummary(
  bucket: WorkshopRebaselineCloudflareBucketInventory,
): Readonly<SafeInventorySummary & { name: string }> {
  return Object.freeze({
    name: bucket.name,
    objectCount: bucket.objectCount,
    totalBytes: bucket.totalBytes,
    inventorySha256: bucket.inventorySha256,
  });
}

function differenceInventory(
  objects: readonly WorkshopRebaselineCloudflareObject[],
  authorized: ReadonlySet<string>,
): SafeInventorySummary {
  return stableInventory(objects.filter(({ key }) => !authorized.has(key)));
}

function missingLedgerInventory(
  authorized: ReadonlySet<string>,
  objects: readonly WorkshopRebaselineCloudflareObject[],
): Readonly<{ pathnameCount: number; pathnameFingerprintSha256: string }> {
  const actual = new Set(objects.map(({ key }) => key));
  const missing = [...authorized].filter((key) => !actual.has(key)).sort();
  return Object.freeze({
    pathnameCount: missing.length,
    pathnameFingerprintSha256: sha256(JSON.stringify(missing)),
  });
}

function targetJournalRows(): readonly FullRecordedMigrationJournalRow[] {
  return Object.freeze(readWorkshopMigrationPlan().map((migration, index) => (
    Object.freeze({
      id: String(index + 1),
      hash: migration.hash,
      createdAt: String(migration.folderMillis),
    })
  )));
}

function exactJournalRows(
  actual: readonly FullRecordedMigrationJournalRow[],
  expected: readonly FullRecordedMigrationJournalRow[],
): boolean {
  const project = (rows: readonly FullRecordedMigrationJournalRow[]) => (
    rows.map(({ id, hash, createdAt }) => ({ id, hash, createdAt }))
  );
  return JSON.stringify(project(actual)) === JSON.stringify(project(expected));
}

async function readRepositoryEvidence() {
  const plan = readWorkshopMigrationPlan();
  const journalBytes = await readFile(resolve(
    workshopRoot,
    'drizzle/meta/_journal.json',
  ));
  const journalSha256 = sha256(journalBytes);
  const targetDirectory = await mkdtemp(join(
    tmpdir(),
    'daoyuan-workshop-rebaseline-target-',
  ));
  let targetVerification: Awaited<ReturnType<
    typeof verifyPGliteCurrentLineage
  >>;
  try {
    const lineage = await freezeWorkshopMigrationLineage(targetDirectory);
    targetVerification = await verifyPGliteCurrentLineage(lineage);
  } finally {
    await rm(targetDirectory, { recursive: true, force: true });
  }
  const catalogManifestSha256 =
    targetVerification.evidence.catalogManifestSha256;
  const runtimeCatalogManifestSha256 = sha256(JSON.stringify(
    createWorkshopCatalogManifest(normalizeWorkshopCatalogRuntimeOwnership(
      targetVerification.catalog,
    )),
  ));
  if (
    catalogManifestSha256 !== workshopDatabaseCatalogManifestSha256
    || runtimeCatalogManifestSha256
      !== workshopDatabaseRuntimeCatalogManifestSha256
  ) {
    throw new Error(
      'Workshop deployment compatibility does not match the current migration lineage',
    );
  }
  const [
    branch,
    commit,
    migrationsTreeOid,
    migrationTreeStatus,
    worktreeStatus,
  ] = await Promise.all([
    execFileAsync('git', ['branch', '--show-current'], { cwd: repositoryRoot }),
    execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: repositoryRoot }),
    execFileAsync('git', ['rev-parse', 'HEAD:apps/workshop/drizzle'], {
      cwd: repositoryRoot,
    }),
    execFileAsync(
      'git',
      ['status', '--porcelain=v1', '--', 'apps/workshop/drizzle'],
      { cwd: repositoryRoot },
    ),
    execFileAsync(
      'git',
      ['status', '--porcelain=v1', '--untracked-files=all'],
      { cwd: repositoryRoot },
    ),
  ]);
  const stableWorktreeStatus = worktreeStatus.stdout.trim();
  if (
    migrationTreeStatus.stdout.trim() !== ''
    || stableWorktreeStatus !== ''
  ) {
    throw new Error(
      'Workshop rebaseline requires a clean committed repository target',
    );
  }
  return Object.freeze({
    branch: branch.stdout.trim(),
    commit: commit.stdout.trim(),
    worktreeStatusEntryCount: 0,
    worktreeStatusSha256: sha256(stableWorktreeStatus),
    migrationsTreeOid: migrationsTreeOid.stdout.trim(),
    migrationTreeClean: migrationTreeStatus.stdout.trim() === '',
    migrationCount: plan.length,
    journalSha256,
    journalFingerprintSha256: fingerprintRecordedMigrationJournal(
      targetJournalRows(),
    ),
    migrations: Object.freeze(plan.map(({ tag, hash, folderMillis, phase }) => (
      Object.freeze({ tag, hash, createdAt: String(folderMillis), phase })
    ))),
    catalogSummary: targetVerification.evidence.catalogSummary,
    catalogTableCount:
      targetVerification.evidence.catalogSummary.tables.count,
    catalogManifestSha256,
    runtimeCatalogManifestSha256,
  });
}

async function canRebuildEmptyRegistry(): Promise<boolean> {
  try {
    const metadata = await stat(resolve(
      workshopRoot,
      'tooling/registry/rebuild-empty-cloudflare-registry.ts',
    ));
    return metadata.isFile();
  } catch (error) {
    if (
      error instanceof Error
      && 'code' in error
      && error.code === 'ENOENT'
    ) return false;
    throw wrapWorkshopRebaselineError(error, {
      code: 'EMPTY_REGISTRY_REBUILD_CAPABILITY_CHECK_FAILED',
    });
  }
}

async function readRuntimePreflightEvidence(
  target: WorkshopRebaselineTarget,
  environment: Readonly<Record<string, string | undefined>>,
  allowRegistryUnready: boolean,
  cloudflare: Readonly<{ accountId: string; apiToken: string }>,
): Promise<RuntimePreflightEvidence> {
  const blockers: string[] = [];
  const origin = targetOrigins[target.environment];
  const readinessContract = workshopRebaselineReadinessContract(
    target.environment,
  );
  let registryQueueConfigurationValid = false;
  let registryQueueConfigurationFailureCode: string | null = null;
  try {
    await prepareWorkshopRegistryDeploymentHook({
      ...cloudflare,
      target: target.environment,
    });
    registryQueueConfigurationValid = true;
  } catch (error) {
    registryQueueConfigurationFailureCode = projectWorkshopRebaselineError(
      error,
      { fallbackCode: 'REGISTRY_QUEUE_CONFIGURATION_INVALID' },
    ).code;
  }
  if (!registryQueueConfigurationValid) {
    registryQueueConfigurationFailureCode ??=
      'REGISTRY_QUEUE_CONFIGURATION_INVALID';
    blockers.push('REGISTRY_QUEUE_CONFIGURATION_INVALID');
  }

  const readinessSecret = environment.DAOYUAN_PRODUCTION_READINESS_SECRET;
  if (
    readinessContract.credentialRequired
    && (typeof readinessSecret !== 'string' || readinessSecret.length === 0)
  ) {
    blockers.push('READINESS_CREDENTIAL_INVALID');
  }
  const probeStatus = async (
    pathname: string,
    authorization?: string,
  ): Promise<Readonly<{
    status: number | null;
    failureCode: string | null;
  }>> => {
    try {
      const response = await fetch(`${origin}${pathname}`, {
        headers: {
          Accept: 'application/json',
          ...(authorization === undefined ? {} : { Authorization: authorization }),
        },
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
      });
      if (response.redirected) {
        throw new WorkshopRebaselineError({
          code: 'RUNTIME_PREFLIGHT_REDIRECTED',
          stage: 'RUNTIME_PREFLIGHT_REDIRECTED',
        });
      }
      await response.body?.cancel();
      return Object.freeze({ status: response.status, failureCode: null });
    } catch (error) {
      const failure = projectWorkshopRebaselineError(error, {
        fallbackCode: 'RUNTIME_PREFLIGHT_REQUEST_FAILED',
      });
      return Object.freeze({ status: null, failureCode: failure.code });
    }
  };
  const [health, readiness] = await Promise.all([
    probeStatus('/workshop/api/healthz'),
    readinessContract.credentialRequired
      && typeof readinessSecret === 'string'
      && readinessSecret.length > 0
      ? probeStatus(
          '/workshop/api/readyz/registry',
          `Bearer ${readinessSecret}`,
        )
      : probeStatus('/workshop/api/readyz/registry'),
  ]);
  if (health.status !== 204) blockers.push('RUNTIME_HEALTH_PREFLIGHT_FAILED');
  const readinessOverrideApplied = target.environment === 'production'
    && allowRegistryUnready
    && readiness.status === 503;
  if (
    readiness.status !== readinessContract.expectedStatus
    && !readinessOverrideApplied
  ) {
    blockers.push('REGISTRY_READINESS_PREFLIGHT_FAILED');
  }
  return Object.freeze({
    origin,
    registryQueueConfigurationValid,
    registryQueueConfigurationFailureCode,
    healthStatus: health.status,
    healthFailureCode: health.failureCode,
    readinessStatus: readiness.status,
    readinessFailureCode: readiness.failureCode,
    readinessExpectedStatus: readinessContract.expectedStatus,
    readinessOverrideApplied,
    blockers: Object.freeze(blockers),
  });
}

function createPool(
  connectionString: string,
  target: WorkshopRebaselineTarget,
  mode: 'apply' | 'dry-run',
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
    application_name: `daoyuan-workshop-${target.environment}-rebaseline-${mode}`,
  });
}

function countWorkshopBusinessRows(
  rowCounts: readonly Readonly<{ table: string; count: string }>[],
): number {
  const registryTables = new Set<string>(
    emptyCloudflareRegistryRebuildTableNames,
  );
  const count = rowCounts.reduce((total, row) => (
    total + (registryTables.has(row.table) ? 0 : Number(row.count))
  ), 0);
  if (!Number.isSafeInteger(count)) {
    throw new Error('Workshop business row count is unsafe');
  }
  return count;
}

function isCertifiedEmptyRegistry(
  input: Readonly<{
    database: Awaited<ReturnType<typeof readWorkshopRebaselineDatabaseEvidence>>;
    cloudflare: WorkshopRebaselineCloudflareEvidence | null;
    contract: WorkshopRebaselineCloudflareContract;
    rowCounts: readonly Readonly<{ table: string; count: string }>[];
  }>,
): boolean {
  if (input.cloudflare === null) return false;
  const businessRowCount = countWorkshopBusinessRows(input.rowCounts);
  const publicKeys = input.cloudflare.buckets.public.objects.map(({ key }) => key);
  const privateKeys = input.cloudflare.buckets.private.objects.map(({ key }) => key);
  const publicAuthorized = new Set(input.database.authorizedObjects.public);
  const privateAuthorized = new Set([
    ...input.database.authorizedObjects.private,
    input.contract.registryPointerKey,
  ]);
  return businessRowCount === 0
    && input.database.nonTerminalWorkCount === 0
    && input.database.registry.headCount === 1
    && input.database.registry.snapshotCount === 1
    && input.database.registry.descriptorCount === 1
    && input.database.registry.indexObjectCount === 1
    && input.database.registry.publicationRequestCount === 1
    && publicKeys.length === 1
    && publicKeys[0]?.startsWith(input.contract.registryIndexPrefix) === true
    && privateKeys.length === 1
    && privateKeys[0] === input.contract.registryPointerKey
    && publicAuthorized.size === 1
    && publicAuthorized.has(publicKeys[0]!)
    && privateAuthorized.size === 1
    && privateAuthorized.has(input.contract.registryPointerKey);
}

function cloudflareCollectionFailure(
  contract: WorkshopRebaselineCloudflareContract,
  failureCode: string,
) {
  return Object.freeze({
    contract: Object.freeze({
      workerName: contract.workerName,
      publicBucketName: contract.publicBucketName,
      privateBucketName: contract.privateBucketName,
      hyperdriveId: contract.hyperdriveId,
      validationWorkflowName: contract.validationWorkflowName,
      publicationWorkflowName: contract.publicationWorkflowName,
      deploymentCompatibilityTag: contract.deploymentCompatibilityTag,
      crons: contract.crons,
      development: contract.development,
      queues: contract.queues,
    }),
    provider: null,
    failure: Object.freeze({ code: failureCode }),
  });
}

export async function runWorkshopRebaseline(
  target: WorkshopRebaselineTarget,
  arguments_: readonly string[],
): Promise<void> {
  const command = parseWorkshopRebaselineArguments(
    target.environment,
    arguments_,
  );
  const collectionBlockers: string[] = [];
  const variables = workshopRebaselineEnvironmentVariables[target.environment];
  const counterpart = counterpartEnvironment(target.environment);
  const counterpartVariables = workshopRebaselineEnvironmentVariables[counterpart];
  const isolatedCloudflareEnvironment = await readCloudflareEnvironment(
    workshopRoot,
    target.environment,
    {},
  );
  const injectedEnvironment = Object.fromEntries(Object.entries(process.env)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
  // The target-specific Cloudflare input is authoritative for Cloudflare and
  // runtime credentials; the isolated Vercel environment supplies Neon facts
  // that are intentionally absent from the local deployment input.
  const environment = Object.freeze({
    ...injectedEnvironment,
    ...isolatedCloudflareEnvironment,
  });
  const cloudflareAccountId = accountIdSchema.parse(requiredEnvironmentValue(
    environment,
    'CLOUDFLARE_ACCOUNT_ID',
  ));
  const cloudflareApiToken = requiredEnvironmentValue(
    environment,
    'CLOUDFLARE_API_TOKEN',
  );
  const runtimePreflight = await readRuntimePreflightEvidence(
    target,
    environment,
    command.allowRegistryUnready,
    { accountId: cloudflareAccountId, apiToken: cloudflareApiToken },
  );
  collectionBlockers.push(...runtimePreflight.blockers);
  const projectId = projectIdSchema.parse(requiredEnvironmentValue(
    environment,
    variables.project,
  ));
  const connection = await evidenceStage(
    'NEON_CONNECTION_CONFIGURATION_FAILED',
    () => loadWorkshopMigrationConnection(variables.connection),
  );
  const connectionIdentity = await evidenceStage(
    'NEON_CONNECTION_IDENTITY_FAILED',
    () => readWorkshopRebaselineNeonConnectionIdentity(
      connection.connectionString,
    ),
  );
  if (
    projectId !== target.neonProjectId
    || connection.databaseName !== target.databaseName
  ) {
    throw new Error('Workshop rebaseline target is not the pinned database');
  }

  const expectedTargetJournal = targetJournalRows();
  const repository = await evidenceStage(
    'REPOSITORY_TARGET_EVIDENCE_FAILED',
    readRepositoryEvidence,
  );
  const contract = await evidenceStage(
    'CLOUDFLARE_TARGET_CONTRACT_FAILED',
    () => readWorkshopRebaselineCloudflareContract(workshopRoot, target),
  );

  let cloudflareProvider: WorkshopRebaselineCloudflareEvidence | null = null;
  let cloudflareProviderFailureCode: string | null = null;
  const r2AccountId = accountIdSchema.parse(requiredEnvironmentValue(
    environment,
    'DAOYUAN_WORKSHOP_R2_ACCOUNT_ID',
  ));
  if (r2AccountId !== cloudflareAccountId) {
    collectionBlockers.push('CLOUDFLARE_R2_ACCOUNT_IDENTITY_MISMATCH');
  }
  try {
    cloudflareProvider = await readWorkshopRebaselineCloudflareEvidence(
      contract,
      {
        accountId: cloudflareAccountId,
        apiToken: cloudflareApiToken,
      },
    );
  } catch (error) {
    cloudflareProviderFailureCode = projectWorkshopRebaselineError(error, {
      fallbackCode: 'CLOUDFLARE_PROVIDER_READBACK_FAILED',
      schemaCode: 'CLOUDFLARE_PROVIDER_RESULT_INVALID',
    }).code;
    collectionBlockers.push('CLOUDFLARE_PROVIDER_READBACK_FAILED');
  }

  const pool = createPool(connection.connectionString, target, command.mode);
  await evidenceStage('DATABASE_SESSION_FAILED', () => withNeonPoolClient<PoolClient>(
    pool,
    async (client) => {
    const session = adaptPoolClient(client);
    const identity = await evidenceStage(
      'DATABASE_IDENTITY_READBACK_FAILED',
      async () => parseSingleIdentity(
        (await session.query(workshopTargetIdentitySql)).rows,
      ),
    );
    const control = await evidenceStage(
      'REBASELINE_CONTROL_READBACK_FAILED',
      () => readWorkshopRebaselineControl(session),
    );
    let controlTargetMatches = control === null;
    let controlTargetFailureCode: string | null = null;
    if (control !== null) {
      try {
        assertWorkshopRebaselineControlTarget(control, {
          operation: command.operation,
          target,
          endpointId: connectionIdentity.endpointId,
          roleName: connectionIdentity.roleName,
          cloudflareAccountId,
          targetMigrationsTreeOid: repository.migrationsTreeOid,
          targetCatalogManifestSha256: repository.catalogManifestSha256,
        });
        controlTargetMatches = true;
      } catch (error) {
        controlTargetMatches = false;
        controlTargetFailureCode = projectWorkshopRebaselineError(error, {
          fallbackCode: 'REBASELINE_CONTROL_TARGET_MISMATCH',
          schemaCode: 'REBASELINE_CONTROL_TARGET_INVALID',
        }).code;
      }
    }
    const fence = await evidenceStage(
      'REBASELINE_WRITE_FENCE_READBACK_FAILED',
      () => readWorkshopRebaselineFenceEvidence(session),
    );
    const ownedReadOnlyFence = control !== null
      && controlTargetMatches
      && fence.databaseDefaultReadOnly === 'on'
      && fence.currentRoleOverrideCount === 0;
    const preflight = await evidenceStage(
      'DATABASE_PREFLIGHT_FAILED',
      () => readWorkshopRemoteDatabasePreflight(session, {
        target: target.environment,
        expectedDatabaseName: target.databaseName,
        providerProjectId: projectId,
        requiredAccess: ownedReadOnlyFence ? 'read-only' : 'read-write',
      }),
    );
    const catalog = await evidenceStage(
      'DATABASE_CATALOG_READBACK_FAILED',
      () => readWorkshopRemoteCatalogSnapshotDuringRebaseline(session),
    );
    const database = await evidenceStage(
      'DATABASE_OPERATIONAL_EVIDENCE_FAILED',
      () => readWorkshopRebaselineDatabaseEvidence(
        session,
        preflight.data.rowCounts.map(({ table }) => table),
        target.environment,
      ),
    );
    if (
      identity.currentRole !== connectionIdentity.roleName
      || identity.currentDatabase !== connectionIdentity.databaseName
      || preflight.data.catalog.workshopTableCount !== catalog.summary.tables.count
    ) {
      collectionBlockers.push('DATABASE_CONNECTION_IDENTITY_READBACK_MISMATCH');
    }
    if (!catalog.ownershipPolicySafe) {
      collectionBlockers.push('DATABASE_CATALOG_SECURITY_POLICY_FAILED');
    }

    const publicAuthorized = new Set(database.authorizedObjects.public);
    const privateAuthorized = new Set([
      ...database.authorizedObjects.private,
      contract.registryPointerKey,
    ]);
    const publicUnledgered = cloudflareProvider === null
      ? null
      : differenceInventory(
          cloudflareProvider.buckets.public.objects,
          publicAuthorized,
        );
    const privateUnledgered = cloudflareProvider === null
      ? null
      : differenceInventory(
          cloudflareProvider.buckets.private.objects,
          privateAuthorized,
        );
    const bucketsResolvedExactly = cloudflareProvider !== null
      && cloudflareProvider.buckets.public.name === contract.publicBucketName
      && cloudflareProvider.buckets.private.name === contract.privateBucketName;
    const exactPurgeInventory = bucketsResolvedExactly
      ? 'verified' as const
      : 'unavailable' as const;
    const emptyRegistryRebuild = await canRebuildEmptyRegistry()
      ? 'available' as const
      : 'unavailable' as const;
    const counterpartProjectId = environment[counterpartVariables.project];
    const counterpartIdentityCollision = counterpartProjectId === projectId;
    const cloudflareReadbackExact = cloudflareProvider !== null
      && cloudflareProvider.providerReadbackExact
      && cloudflareProvider.hyperdrive.endpointId === connectionIdentity.endpointId
      && cloudflareProvider.hyperdrive.databaseName === connectionIdentity.databaseName
      && cloudflareProvider.hyperdrive.roleName === connectionIdentity.roleName
      && r2AccountId === cloudflareAccountId;
    if (
      control === null
      && (fence.guardFunctionExists || fence.guardTriggerCount !== 0)
    ) collectionBlockers.push('UNOWNED_REBASELINE_WRITE_GUARDS');
    const certifiedEmptyRegistry = isCertifiedEmptyRegistry({
      database,
      cloudflare: cloudflareProvider,
      contract,
      rowCounts: preflight.data.rowCounts,
    });
    const registryRebuildCheckpointCertified = certifiedEmptyRegistry
      && control !== null
      && control.operation === 'destructive-reset'
      && (
        control.phase === 'registry-write-window'
        || control.phase === 'registry-rebuilt'
        || control.phase === 'verified'
      );
    const currentInventoryIsControlSubset = control === null
      || registryRebuildCheckpointCertified
      || (cloudflareProvider !== null
        && (control.operation === 'asset-in-place'
          && control.assetRawObjectKeys !== null
          ? workshopRebaselineCloudflareRetainedInventoryIsExact({
              initial: control.initialStorage.public,
              current: cloudflareProvider.buckets.public,
              removedKeys: new Set(),
            })
            && workshopRebaselineCloudflareRetainedInventoryIsExact({
              initial: control.initialStorage.private,
              current: cloudflareProvider.buckets.private,
              removedKeys: new Set(control.assetRawObjectKeys),
            })
          : inventoryIsAuthorizedSubset(
              cloudflareProvider.buckets.public,
              control.initialStorage.public,
            )
            && inventoryIsAuthorizedSubset(
              cloudflareProvider.buckets.private,
              control.initialStorage.private,
              new Map([[
                control.r2WriteProbeKey,
                workshopRebaselineR2ProbeByteLength,
              ]]),
            )));
    const businessRowCount = countWorkshopBusinessRows(
      preflight.data.rowCounts,
    );
    const baseGate = evaluateWorkshopRebaselineGates(target, {
      collectionBlockers,
      identity: {
        environment: target.environment,
        platform: target.platform,
        neonProjectId: projectId,
        databaseName: identity.currentDatabase,
        endpointId: connectionIdentity.endpointId,
        roleName: identity.currentRole,
        cloudflareAccountId,
        cloudflareWorkerName: cloudflareProvider === null
          ? null
          : contract.workerName,
        cloudflareProviderReadbackExact: cloudflareReadbackExact,
        bucketsResolvedExactly,
        counterpartIdentityCollision,
      },
      database: {
        journalRows: database.journalRows,
        catalogManifestSha256: catalog.manifestSha256,
        catalogTableCount: catalog.summary.tables.count,
        catalogObjectCount: preflight.data.catalog.workshopObjectCount,
        businessRowCount,
        nonIdleClientConnections: preflight.data.activity.nonIdleClientConnections,
        openTransactions: preflight.data.activity.openTransactions,
        nonTerminalWorkCount: database.nonTerminalWorkCount,
        counterpartLedgerRowCount: database.counterpartLedgerRowCount,
      },
      cloudflare: {
        activeWorkflowCount: cloudflareProvider?.activeWorkflowCount ?? null,
        workerDeploymentCompatible:
          cloudflareProvider?.deployment.compatible ?? null,
      },
      storage: {
        publicObjectCount: cloudflareProvider?.buckets.public.objectCount ?? null,
        privateObjectCount: cloudflareProvider?.buckets.private.objectCount ?? null,
        certifiedEmptyRegistry,
        currentInventoryIsControlSubset,
      },
      control: {
        present: control !== null,
        targetMatches: controlTargetMatches,
        databaseDefaultReadOnly: fence.databaseDefaultReadOnly,
        guardFunctionExists: fence.guardFunctionExists,
        guardTriggerCount: fence.guardTriggerCount,
        currentRoleOverrideCount: fence.currentRoleOverrideCount,
      },
      capabilities: {
        exactPurgeInventory,
        emptyRegistryRebuild,
      },
      expected: {
        targetJournalRows: expectedTargetJournal,
        targetCatalogManifestSha256: repository.runtimeCatalogManifestSha256,
        targetCatalogTableCount: repository.catalogTableCount,
      },
    });
    const assetMode = command.operation === 'asset-in-place';
    const assetTargetVerifyOnly = assetMode
      && baseGate.lineage === 'current-target'
      && control === null
      && fence.databaseDefaultReadOnly === 'off';
    const assetTargetIrrelevantBlockers = new Set([
      'CLOUDFLARE_HAS_ACTIVE_WORKFLOWS',
      'DATABASE_HAS_NON_IDLE_CLIENT_CONNECTIONS',
      'DATABASE_HAS_OPEN_TRANSACTIONS',
      'EMPTY_REGISTRY_REBUILD_UNAVAILABLE',
      'EXACT_EXTERNAL_OBJECT_PURGE_UNAVAILABLE',
    ]);
    const assetBlockers = baseGate.blockers.filter((blocker) => (
      !assetMode || (
        blocker !== 'EMPTY_REGISTRY_REBUILD_UNAVAILABLE'
        && (!assetTargetVerifyOnly
          || !assetTargetIrrelevantBlockers.has(blocker))
      )
    ));
    const assetLineageUnsafe = assetMode && (
      repository.migrations.at(-1)?.phase !== 'rebaseline'
      || (!exactJournalRows(database.journalRows, expectedTargetJournal)
        && !exactJournalRows(
          database.journalRows,
          expectedTargetJournal.slice(0, -1),
        ))
    );
    if (assetLineageUnsafe) assetBlockers.push('ASSET_REBASELINE_LINEAGE_UNSAFE');
    if (
      assetMode
      && control === null
      && fence.databaseDefaultReadOnly !== 'off'
    ) assetBlockers.push('UNOWNED_DATABASE_READ_ONLY_FENCE');
    if (
      assetTargetVerifyOnly
      && cloudflareProvider?.deployment.compatible !== true
    ) assetBlockers.push('COMPATIBLE_WORKER_DEPLOYMENT_REQUIRED');
    const gate = assetMode
      ? Object.freeze({
          ...baseGate,
          state: assetTargetVerifyOnly ? 'complete' as const : baseGate.state,
          disposition: assetBlockers.length === 0
            ? assetTargetVerifyOnly
              || baseGate.disposition === 'idempotent-verify-only'
              ? 'idempotent-verify-only' as const
              : 'rebaseline-plan-ready' as const
            : 'blocked' as const,
          blockers: Object.freeze([...new Set(assetBlockers)].sort()),
        })
      : baseGate;

    const registryPointerInventory = cloudflareProvider === null
      ? null
      : stableInventory(cloudflareProvider.buckets.private.objects.filter(
          ({ key }) => key === contract.registryPointerKey,
        ));
    const registryIndexInventory = cloudflareProvider === null
      ? null
      : stableInventory(cloudflareProvider.buckets.public.objects.filter(
          ({ key }) => key.startsWith(contract.registryIndexPrefix),
        ));
    const registryLedgerStatuses = database.nonTerminal.filter(
      ({ subsystem }) => subsystem === 'registry',
    );
    const externalObjectLedgers = database.externalObjectLedgers;
    const evidence = Object.freeze({
      schemaVersion: 1 as const,
      data: Object.freeze({
        mode: command.mode,
        operation: command.operation,
        mutationPerformed: false,
        observedAt: identity.observedAt,
        target: Object.freeze({
          environment: target.environment,
          platform: target.platform,
          neon: Object.freeze({
            projectId,
            endpointId: connectionIdentity.endpointId,
            endpointHost: connectionIdentity.endpointHost,
            databaseName: identity.currentDatabase,
            roleName: identity.currentRole,
            identitySource: 'isolated-environment-and-database' as const,
          }),
          cloudflare: cloudflareProvider === null
            ? cloudflareCollectionFailure(
                contract,
                cloudflareProviderFailureCode
                  ?? 'CLOUDFLARE_PROVIDER_READBACK_FAILED',
              )
            : Object.freeze({
                contract: Object.freeze({
                  workerName: contract.workerName,
                  publicBucketName: contract.publicBucketName,
                  privateBucketName: contract.privateBucketName,
                  hyperdriveId: contract.hyperdriveId,
                  validationWorkflowName: contract.validationWorkflowName,
                  publicationWorkflowName: contract.publicationWorkflowName,
                  deploymentCompatibilityTag:
                    contract.deploymentCompatibilityTag,
                  crons: contract.crons,
                  development: contract.development,
                  queues: contract.queues,
                }),
                provider: Object.freeze({
                  account: cloudflareProvider.account,
                  bindingsMatchContract: cloudflareProvider.bindingsMatchContract,
                  hyperdrive: cloudflareProvider.hyperdrive,
                  workflows: cloudflareProvider.workflows,
                  activeWorkflowCount: cloudflareProvider.activeWorkflowCount,
                  deployment: cloudflareProvider.deployment,
                  queues: cloudflareProvider.queues,
                  schedules: cloudflareProvider.schedules,
                  providerReadbackExact: cloudflareReadbackExact,
                }),
              }),
          environmentIsolation: Object.freeze({
            counterpartEnvironment: contract.counterpart.environment,
            cloudflareWorkerName: contract.counterpart.workerName,
            cloudflareBucketNames: contract.counterpart.bucketNames,
            cloudflareHyperdriveId: contract.counterpart.hyperdriveId,
            cloudflareWorkflowNames: contract.counterpart.workflowNames,
            cloudflareQueues: contract.counterpart.queues,
            neonProjectIdentityCollision: counterpartIdentityCollision,
          }),
        }),
        lineage: Object.freeze({
          observed: gate.lineage,
          journal: Object.freeze({
            exists: preflight.data.journal.exists,
            entryCount: database.journalRows.length,
            rows: database.journalRows,
            fingerprintSha256: database.journalFingerprintSha256,
            waterline: preflight.data.journal.waterline,
          }),
          catalog: Object.freeze({
            workshopTableCount: catalog.summary.tables.count,
            workshopObjectCount: preflight.data.catalog.workshopObjectCount,
            manifestSha256: catalog.manifestSha256,
            summary: catalog.summary,
            ownershipPolicy: catalog.ownershipPolicy,
            ownershipPolicySafe: catalog.ownershipPolicySafe,
          }),
          resetPolicy: Object.freeze({
            sourceLineage: 'fixed-target-explicit-operation',
            exactEnvironmentIdentityRequired: true,
            exactBucketInventoryRequired: true,
            emptyR2RequiredBeforeDatabaseReset:
              !assetMode,
          }),
          expectedTarget: repository,
        }),
        database: Object.freeze({
          serverVersion: preflight.data.serverVersion,
          serverVersionNum: preflight.data.serverVersionNum,
          currentSchema: preflight.data.currentSchema,
          privileges: preflight.data.privileges,
          activity: preflight.data.activity,
          rowCounts: preflight.data.rowCounts,
          statusCounts: preflight.data.statusCounts,
          nonTerminalWorkCount: database.nonTerminalWorkCount,
          nonTerminal: database.nonTerminal,
          externalObjects: Object.freeze({
            ledgerRowCount: database.externalObjectLedgerRowCount,
            distinctObjectCount: database.distinctExternalObjectCount,
            fingerprintSha256: database.externalObjectFingerprintSha256,
            counterpartEnvironment: counterpart,
            counterpartLedgerRowCount: database.counterpartLedgerRowCount,
            ledgers: externalObjectLedgers,
          }),
        }),
        storage: cloudflareProvider === null
          ? null
          : Object.freeze({
              accountId: cloudflareProvider.account.id,
              public: safeBucketSummary(cloudflareProvider.buckets.public),
              private: safeBucketSummary(cloudflareProvider.buckets.private),
              authorization: Object.freeze({
                publicUnledgered,
                privateUnledgered,
                publicMissingLedgerObjects: missingLedgerInventory(
                  publicAuthorized,
                  cloudflareProvider.buckets.public.objects,
                ),
                privateMissingLedgerObjects: missingLedgerInventory(
                  privateAuthorized,
                  cloudflareProvider.buckets.private.objects,
                ),
                exactPurgeInventory,
              }),
            }),
        registry: Object.freeze({
          database: database.registry,
          statuses: registryLedgerStatuses,
          pointer: Object.freeze({
            bucketName: contract.privateBucketName,
            pathname: contract.registryPointerKey,
            inventory: registryPointerInventory,
          }),
          descriptor: Object.freeze({
            durableRowCount: database.registry.descriptorCount,
            physicalObjectIsCurrentPointer: true,
          }),
          index: Object.freeze({
            bucketName: contract.publicBucketName,
            prefix: contract.registryIndexPrefix,
            inventory: registryIndexInventory,
            durableObjectRowCount: database.registry.indexObjectCount,
          }),
          history: Object.freeze({
            durableSnapshotRowCount: database.registry.snapshotCount,
            durableHeadRowCount: database.registry.headCount,
          }),
          objectLedgers: externalObjectLedgers.filter(
            ({ table }) => table.startsWith('workshop_registry_'),
          ),
        }),
        safety: Object.freeze({
          runtimePreflight: Object.freeze({
            origin: runtimePreflight.origin,
            registryQueueConfigurationValid:
              runtimePreflight.registryQueueConfigurationValid,
            registryQueueConfigurationFailureCode:
              runtimePreflight.registryQueueConfigurationFailureCode,
            healthStatus: runtimePreflight.healthStatus,
            healthFailureCode: runtimePreflight.healthFailureCode,
            readinessStatus: runtimePreflight.readinessStatus,
            readinessFailureCode: runtimePreflight.readinessFailureCode,
            readinessExpectedStatus:
              runtimePreflight.readinessExpectedStatus,
            readinessOverrideApplied:
              runtimePreflight.readinessOverrideApplied,
          }),
          shutdownBoundary: Object.freeze({
            status: fence.databaseDefaultReadOnly === 'on'
              ? 'database-read-only-fenced' as const
              : 'not-fenced' as const,
            requirement: 'A persistent database-default read-only fence must cover the complete mutation window.',
            observedActiveWorkflowCount: cloudflareProvider?.activeWorkflowCount ?? null,
            observedNonIdleClientConnections:
              preflight.data.activity.nonIdleClientConnections,
            observedOpenTransactions: preflight.data.activity.openTransactions,
            observedNonTerminalWorkCount: database.nonTerminalWorkCount,
          }),
          operatorControl: control === null
            ? null
            : Object.freeze({
                schemaVersion: control.schemaVersion,
                operationId: control.operationId,
                phase: control.phase,
                createdAt: control.createdAt,
                updatedAt: control.updatedAt,
                targetMatches: controlTargetMatches,
                targetFailureCode: controlTargetFailureCode,
                currentInventoryIsInitialSubset:
                  currentInventoryIsControlSubset,
              }),
          fence: Object.freeze({
            databaseDefaultReadOnly: fence.databaseDefaultReadOnly,
            currentRoleOverrideCount: fence.currentRoleOverrideCount,
            guardFunctionExists: fence.guardFunctionExists,
            guardTriggerCount: fence.guardTriggerCount,
          }),
          exactPurgeInventory,
          emptyRegistryRebuild,
          irreversibleBoundary: `Only the explicit ${command.operation} plan may mutate ${target.environment} R2 or database state.`,
          recoveryBoundary: `Keep ${target.environment} stopped after a failed mutation; never recover from ${counterpart} or another database.`,
        }),
        plan: Object.freeze({
          state: gate.state,
          disposition: gate.disposition,
          blockers: gate.blockers,
          applySequence: assetMode
            ? Object.freeze([
                'acquire-fixed-target-operator-lock',
                'establish-persistent-database-read-only-fence',
                'freeze-legacy-raw-pathnames-and-gc-outbox-identities',
                'drain-legacy-upload-grants',
                'delete-exact-legacy-raw-objects-and-verify-absence',
                'verify-retained-r2-inventory',
                'apply-and-reapply-current-migration-lineage',
                'verify-catalog-worker-and-runtime-probes',
                'release-write-fence',
              ])
            : createWorkshopRebaselineApplySequence(target.environment),
          partialFailureBoundaries: assetMode
            ? Object.freeze([
                Object.freeze({
                  after: 'legacy-raw-delete-or-head-failure',
                  action: 'stop-before-migration-and-keep-write-fence',
                }),
                Object.freeze({
                  after: 'migration-or-verification-failure',
                  action: `keep-${target.environment}-stopped`,
                }),
              ])
            : createWorkshopRebaselineFailureBoundaries(target.environment),
        }),
      }),
    });
    process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
    if (command.mode === 'apply') {
      if (gate.disposition === 'blocked') {
        process.stderr.write(
          `Workshop ${target.environment} rebaseline apply blocked; no mutation was performed.\n`,
        );
        process.exitCode = 1;
      } else if (gate.disposition === 'rebaseline-plan-ready') {
        if (cloudflareProvider === null) {
          throw new Error('Workshop Cloudflare apply evidence is unavailable');
        }
        const execute = assetMode
          ? executeWorkshopAssetInPlaceRebaseline
          : executeWorkshopRebaseline;
        const result = await execute({
          target,
          contract,
          cloudflare: {
            accountId: cloudflareAccountId,
            apiToken: cloudflareApiToken,
            initialEvidence: cloudflareProvider,
          },
          database: {
            connectionString: connection.connectionString,
            client,
            endpointId: connectionIdentity.endpointId,
            roleName: connectionIdentity.roleName,
            targetJournalRows: expectedTargetJournal,
            targetCatalogManifestSha256: repository.catalogManifestSha256,
            targetRuntimeCatalogManifestSha256:
              repository.runtimeCatalogManifestSha256,
            targetCatalogTableCount: repository.catalogTableCount,
            destructiveResetRequired: gate.state === 'not-started'
              || gate.state === 'purge-in-progress'
              || gate.state === 'purge-complete',
          },
          repository: {
            targetMigrationsTreeOid: repository.migrationsTreeOid,
          },
          environment,
        });
        process.stdout.write(`${JSON.stringify({
          schemaVersion: 1,
          data: Object.freeze({
            kind: 'apply-result',
            ...result,
          }),
        }, null, 2)}\n`);
      }
    }
    },
  ));
}

function safeFailureCode(
  target: WorkshopRebaselineTarget,
  error: unknown,
): string {
  if (error instanceof WorkshopRebaselineError) return error.code;
  if (error instanceof z.ZodError) {
    return 'OPERATOR_CONFIGURATION_OR_PROVIDER_RESULT_INVALID';
  }
  if (!(error instanceof Error)) {
    return 'READ_ONLY_EVIDENCE_COLLECTION_FAILED';
  }
  if (error.message.startsWith('Usage:')) return 'ARGUMENTS_INVALID';
  if (error.message.includes('environment is missing')) {
    return 'OPERATOR_CONFIGURATION_INCOMPLETE';
  }
  if (error.message.includes('target is not the pinned database')) {
    return `TARGET_IS_NOT_PINNED_WORKSHOP_${target.environment.toUpperCase()}`;
  }
  if (error.message.includes('cannot classify external ledger')) {
    return 'EXTERNAL_OBJECT_LEDGER_CLASSIFICATION_UNRESOLVED';
  }
  if (
    error.message.includes('target migration plan drifted')
    || error.message.includes('target journal drifted')
  ) {
    return 'REPOSITORY_TARGET_LINEAGE_DRIFTED';
  }
  return projectWorkshopRebaselineError(error, {
    fallbackCode: 'READ_ONLY_EVIDENCE_COLLECTION_FAILED',
  }).code;
}

function projectSafeFailure(
  target: WorkshopRebaselineTarget,
  error: unknown,
) {
  const failure = projectWorkshopRebaselineError(error, {
    fallbackCode: 'READ_ONLY_EVIDENCE_COLLECTION_FAILED',
    schemaCode: 'OPERATOR_CONFIGURATION_OR_PROVIDER_RESULT_INVALID',
  });
  const code = safeFailureCode(target, error);
  return Object.freeze({
    ...failure,
    code,
    stage: failure.code === code ? failure.stage : code,
  });
}

export async function runWorkshopRebaselineCli(
  target: WorkshopRebaselineTarget,
  arguments_: readonly string[] = process.argv.slice(2),
): Promise<void> {
  const requestedApply = arguments_.includes('--apply');
  let applySucceeded = false;
  await runWorkshopRebaseline(target, arguments_)
    .then(() => {
      applySucceeded = requestedApply && process.exitCode !== 1;
    })
    .catch((error: unknown) => {
      if (!requestedApply) {
        const failure = projectSafeFailure(target, error);
        process.stderr.write(
          `Workshop ${target.environment} rebaseline dry-run failed: ${
            formatWorkshopRebaselineFailure(failure)
          }; no mutation was performed.\n`,
        );
        process.exitCode = 1;
        return;
      }
      const operatorFailure = workshopRebaselineOperatorFailure(error);
      process.stderr.write(operatorFailure.mutationPerformed
        ? `Workshop ${target.environment} rebaseline stopped: ${formatWorkshopRebaselineFailure(operatorFailure)}; mutationPerformed=${operatorFailure.mutationPerformed}. The persistent write fence remains active.\n`
        : `Workshop ${target.environment} rebaseline blocked: ${formatWorkshopRebaselineFailure(projectSafeFailure(target, error))}; no mutation was performed.\n`);
      process.exitCode = 1;
    });
  if (applySucceeded) {
    await runWorkshopRebaseline(target, []).catch((error: unknown) => {
      const failure = projectSafeFailure(target, error);
      process.stderr.write(
        `Workshop ${target.environment} post-apply verification failed: ${
          formatWorkshopRebaselineFailure(failure)
        }.\n`,
      );
      process.exitCode = 1;
    });
  }
}
