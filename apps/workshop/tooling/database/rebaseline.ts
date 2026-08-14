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
import { readWorkshopConsolidationReference } from '../testing/database-consolidation-reference';
import { loadWorkshopMigrationConnection } from './drizzle-config';
import { readWorkshopMigrationPlan } from './migration-contract';
import {
  fingerprintRecordedMigrationJournal,
  workshopTargetIdentitySchema,
  workshopTargetIdentitySql,
  type FullRecordedMigrationJournalRow,
} from './migration-plumbing';
import { materializePinnedWorkshopConsolidationSource } from './pinned-consolidation-source';
import {
  readWorkshopRebaselineCloudflareContract,
  readWorkshopRebaselineCloudflareEvidence,
  type WorkshopRebaselineCloudflareBucketInventory,
  type WorkshopRebaselineCloudflareContract,
  type WorkshopRebaselineCloudflareEvidence,
  type WorkshopRebaselineCloudflareObject,
} from './rebaseline-cloudflare';
import {
  counterpartEnvironment,
  createWorkshopRebaselineApplySequence,
  createWorkshopRebaselineFailureBoundaries,
  evaluateWorkshopRebaselineGates,
  parseWorkshopRebaselineArguments,
  workshopRebaselineEnvironmentVariables,
  type WorkshopRebaselineTarget,
} from './rebaseline-contract';
import { readWorkshopRebaselineDatabaseEvidence } from './rebaseline-database-evidence';
import { readWorkshopRebaselineNeonConnectionIdentity } from './rebaseline-neon';
import { readWorkshopRemoteCatalogSnapshot } from './remote-catalog-verifier';
import { readWorkshopRemoteDatabasePreflight } from './remote-preflight';

const workshopRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const repositoryRoot = resolve(workshopRoot, '../..');
const execFileAsync = promisify(execFile);
const projectIdSchema = z.string().regex(/^[a-z0-9-]{1,60}$/u);
const accountIdSchema = z.string().regex(/^[a-f0-9]{32}$/u);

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

class WorkshopRebaselineEvidenceStageError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.name = 'WorkshopRebaselineEvidenceStageError';
    this.code = code;
  }
}

async function evidenceStage<T>(
  code: string,
  action: () => T | Promise<T>,
): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (
      error instanceof Error
      && /^WORKSHOP_(?:PREVIEW|PRODUCTION)_DATABASE_[A-Za-z0-9_.:]+$/u
        .test(error.message)
    ) {
      throw new WorkshopRebaselineEvidenceStageError(error.message);
    }
    throw new WorkshopRebaselineEvidenceStageError(code);
  }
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

function projectJournalRows(
  rows: readonly FullRecordedMigrationJournalRow[],
): readonly FullRecordedMigrationJournalRow[] {
  return Object.freeze(rows.map(({ id, hash, createdAt }) => Object.freeze({
    id,
    hash,
    createdAt,
  })));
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

async function readRepositoryEvidence(reference: Awaited<
  ReturnType<typeof readWorkshopConsolidationReference>
>) {
  const plan = readWorkshopMigrationPlan();
  const expectedMigrations = reference.target.migrations;
  if (
    plan.length !== reference.target.migrationCount
    || plan.some((migration, index) => (
      migration.tag !== expectedMigrations[index]?.tag
      || migration.hash !== expectedMigrations[index]?.sha256
    ))
  ) {
    throw new Error('Workshop rebaseline target migration plan drifted');
  }
  const journalBytes = await readFile(resolve(
    workshopRoot,
    'drizzle/meta/_journal.json',
  ));
  const journalSha256 = sha256(journalBytes);
  if (journalSha256 !== reference.target.journalSha256) {
    throw new Error('Workshop rebaseline target journal drifted');
  }
  const [commit, migrationsTreeOid, migrationTreeStatus] = await Promise.all([
    execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: repositoryRoot }),
    execFileAsync('git', ['rev-parse', 'HEAD:apps/workshop/drizzle'], {
      cwd: repositoryRoot,
    }),
    execFileAsync(
      'git',
      ['status', '--porcelain=v1', '--', 'apps/workshop/drizzle'],
      { cwd: repositoryRoot },
    ),
  ]);
  return Object.freeze({
    commit: commit.stdout.trim(),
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
    catalogTableCount: reference.target.catalogSummary.tables.count,
    catalogManifestSha256: reference.target.catalogManifestSha256,
  });
}

async function readExpectedSourceJournal(
  reference: Awaited<ReturnType<typeof readWorkshopConsolidationReference>>,
  target: WorkshopRebaselineTarget,
): Promise<readonly FullRecordedMigrationJournalRow[]> {
  const temporaryDirectory = await mkdtemp(join(
    tmpdir(),
    `daoyuan-workshop-${target.environment}-rebaseline-`,
  ));
  try {
    const source = await materializePinnedWorkshopConsolidationSource(
      temporaryDirectory,
      reference,
    );
    return projectJournalRows(source.migrations);
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

async function canRebuildEmptyRegistry(): Promise<boolean> {
  try {
    const metadata = await stat(resolve(
      workshopRoot,
      'tooling/registry/rebuild-empty-cloudflare-registry.ts',
    ));
    return metadata.isFile();
  } catch {
    return false;
  }
}

function createPool(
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
    application_name: `daoyuan-workshop-${target.environment}-rebaseline-dry-run`,
  });
}

function cloudflareCollectionFailure(
  contract: WorkshopRebaselineCloudflareContract,
) {
  return Object.freeze({
    contract: Object.freeze({
      workerName: contract.workerName,
      publicBucketName: contract.publicBucketName,
      privateBucketName: contract.privateBucketName,
      quarantineBucketName: contract.quarantineBucketName,
      quarantinePrefix: contract.quarantinePrefix,
      hyperdriveId: contract.hyperdriveId,
      validationWorkflowName: contract.validationWorkflowName,
      publicationWorkflowName: contract.publicationWorkflowName,
      crons: contract.crons,
    }),
    provider: null,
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
  const environment = await readCloudflareEnvironment(
    workshopRoot,
    target.environment,
    process.env,
  );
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

  const reference = await evidenceStage(
    'CONSOLIDATION_REFERENCE_FAILED',
    readWorkshopConsolidationReference,
  );
  const expectedSourceJournal = await evidenceStage(
    'PINNED_SOURCE_LINEAGE_FAILED',
    () => readExpectedSourceJournal(reference, target),
  );
  const expectedTargetJournal = targetJournalRows();
  const repository = await evidenceStage(
    'REPOSITORY_TARGET_EVIDENCE_FAILED',
    () => readRepositoryEvidence(reference),
  );
  const contract = await evidenceStage(
    'CLOUDFLARE_TARGET_CONTRACT_FAILED',
    () => readWorkshopRebaselineCloudflareContract(workshopRoot, target),
  );

  let cloudflareProvider: WorkshopRebaselineCloudflareEvidence | null = null;
  const cloudflareAccountId = accountIdSchema.parse(requiredEnvironmentValue(
    environment,
    'CLOUDFLARE_ACCOUNT_ID',
  ));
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
        apiToken: requiredEnvironmentValue(
          environment,
          'CLOUDFLARE_API_TOKEN',
        ),
      },
    );
  } catch {
    collectionBlockers.push('CLOUDFLARE_PROVIDER_READBACK_FAILED');
  }

  const pool = createPool(connection.connectionString, target);
  let client: PoolClient | undefined;
  let databaseFailed = false;
  try {
    client = await evidenceStage('DATABASE_CONNECTION_FAILED', () => pool.connect());
    const session = adaptPoolClient(client);
    const identity = await evidenceStage(
      'DATABASE_IDENTITY_READBACK_FAILED',
      async () => parseSingleIdentity(
        (await session.query(workshopTargetIdentitySql)).rows,
      ),
    );
    const preflight = await evidenceStage(
      'DATABASE_PREFLIGHT_FAILED',
      () => readWorkshopRemoteDatabasePreflight(session, {
        target: target.environment,
        expectedDatabaseName: target.databaseName,
        providerProjectId: projectId,
      }),
    );
    const catalog = await evidenceStage(
      'DATABASE_CATALOG_READBACK_FAILED',
      () => readWorkshopRemoteCatalogSnapshot(session),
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
    const gate = evaluateWorkshopRebaselineGates(target, {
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
        nonIdleClientConnections: preflight.data.activity.nonIdleClientConnections,
        openTransactions: preflight.data.activity.openTransactions,
        nonTerminalWorkCount: database.nonTerminalWorkCount,
        counterpartLedgerRowCount: database.counterpartLedgerRowCount,
      },
      cloudflare: {
        activeWorkflowCount: cloudflareProvider?.activeWorkflowCount ?? null,
      },
      capabilities: {
        exactPurgeInventory,
        emptyRegistryRebuild,
      },
      expected: {
        sourceJournalRows: expectedSourceJournal,
        targetJournalRows: expectedTargetJournal,
        targetCatalogManifestSha256: reference.target.catalogManifestSha256,
        targetCatalogTableCount: reference.target.catalogSummary.tables.count,
      },
    });

    const quarantineInventory = cloudflareProvider === null
      ? null
      : stableInventory(cloudflareProvider.buckets.private.objects.filter(
          ({ key }) => key.startsWith(contract.quarantinePrefix),
        ));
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
            ? cloudflareCollectionFailure(contract)
            : Object.freeze({
                contract: Object.freeze({
                  workerName: contract.workerName,
                  publicBucketName: contract.publicBucketName,
                  privateBucketName: contract.privateBucketName,
                  quarantineBucketName: contract.quarantineBucketName,
                  quarantinePrefix: contract.quarantinePrefix,
                  hyperdriveId: contract.hyperdriveId,
                  validationWorkflowName: contract.validationWorkflowName,
                  publicationWorkflowName: contract.publicationWorkflowName,
                  crons: contract.crons,
                }),
                provider: Object.freeze({
                  account: cloudflareProvider.account,
                  bindingsMatchContract: cloudflareProvider.bindingsMatchContract,
                  hyperdrive: cloudflareProvider.hyperdrive,
                  workflows: cloudflareProvider.workflows,
                  activeWorkflowCount: cloudflareProvider.activeWorkflowCount,
                  deployment: cloudflareProvider.deployment,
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
          }),
          expectedSource: Object.freeze({
            commit: reference.source.commit,
            migrationsTreeOid: reference.source.migrationsTreeOid,
            migrationCount: expectedSourceJournal.length,
            journalSha256: reference.source.journal.sha256,
            journalFingerprintSha256: fingerprintRecordedMigrationJournal(
              expectedSourceJournal,
            ),
            waterlineSha256: reference.source.waterline.sha256,
            catalogTableCount: target.sourceCatalog.tableCount,
            catalogObjectCount: target.sourceCatalog.objectCount,
            catalogManifestSha256: target.sourceCatalog.manifestSha256,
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
              quarantine: Object.freeze({
                name: contract.quarantineBucketName,
                prefix: contract.quarantinePrefix,
                inventory: quarantineInventory,
              }),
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
            releaseStateRowCount: database.registry.releaseStateCount,
          }),
          objectLedgers: externalObjectLedgers.filter(
            ({ table }) => table.startsWith('workshop_registry_'),
          ),
        }),
        safety: Object.freeze({
          shutdownBoundary: Object.freeze({
            status: 'operator-managed' as const,
            requirement: `Keep the isolated ${target.environment} service stopped for the complete rebaseline window.`,
            observedActiveWorkflowCount: cloudflareProvider?.activeWorkflowCount ?? null,
            observedNonIdleClientConnections:
              preflight.data.activity.nonIdleClientConnections,
            observedOpenTransactions: preflight.data.activity.openTransactions,
            observedNonTerminalWorkCount: database.nonTerminalWorkCount,
          }),
          exactPurgeInventory,
          emptyRegistryRebuild,
          irreversibleBoundary: `Deleting ${target.environment} R2 objects or rebaselining the ${target.environment} database is irreversible without an explicit backup.`,
          recoveryBoundary: `Keep ${target.environment} stopped after the first destructive action; recover only from a separately verified backup, never from ${counterpart} or another database.`,
        }),
        plan: Object.freeze({
          disposition: gate.disposition,
          blockers: gate.blockers,
          applySequence: createWorkshopRebaselineApplySequence(
            target.environment,
          ),
          partialFailureBoundaries: createWorkshopRebaselineFailureBoundaries(
            target.environment,
          ),
        }),
      }),
    });
    process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
    if (command.mode === 'apply' && gate.disposition !== 'idempotent-verify-only') {
      process.stderr.write(
        `Workshop ${target.environment} rebaseline apply blocked; no mutation was performed.\n`,
      );
      process.exitCode = 1;
    }
  } catch (error) {
    databaseFailed = true;
    throw error;
  } finally {
    client?.release(databaseFailed);
    await pool.end();
  }
}

function safeFailureCode(
  target: WorkshopRebaselineTarget,
  error: unknown,
): string {
  if (error instanceof WorkshopRebaselineEvidenceStageError) return error.code;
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
  return 'READ_ONLY_EVIDENCE_COLLECTION_FAILED';
}

export async function runWorkshopRebaselineCli(
  target: WorkshopRebaselineTarget,
  arguments_: readonly string[] = process.argv.slice(2),
): Promise<void> {
  await runWorkshopRebaseline(target, arguments_).catch((error: unknown) => {
    process.stderr.write(
      `Workshop ${target.environment} rebaseline blocked: ${safeFailureCode(target, error)}; no mutation was performed.\n`,
    );
    process.exitCode = 1;
  });
}
