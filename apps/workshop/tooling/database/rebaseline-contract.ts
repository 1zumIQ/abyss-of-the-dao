import type {
  WorkshopMigrationEnvironmentVariable,
} from './drizzle-config';
import type {
  FullRecordedMigrationJournalRow,
} from './migration-plumbing';

export type WorkshopRebaselineEnvironment = 'preview' | 'production';

export type WorkshopRebaselineTarget = Readonly<{
  environment: WorkshopRebaselineEnvironment;
  platform: 'cloudflare';
  neonProjectId: string;
  databaseName: string;
  sourceCatalog: Readonly<{
    manifestSha256: string;
    tableCount: number;
    objectCount: number;
  }>;
  cloudflare: Readonly<{
    workerName: string;
    publicBucketName: string;
    privateBucketName: string;
    hyperdriveId: string;
    validationWorkflowName: string;
    publicationWorkflowName: string;
  }>;
}>;

export const workshopRebaselineEnvironmentVariables = Object.freeze({
  preview: Object.freeze({
    connection: 'STORAGE_PREVIEW_DATABASE_URL_UNPOOLED',
    project: 'STORAGE_PREVIEW_NEON_PROJECT_ID',
  }),
  production: Object.freeze({
    connection: 'STORAGE_PROD_DATABASE_URL_UNPOOLED',
    project: 'STORAGE_PROD_NEON_PROJECT_ID',
  }),
} satisfies Readonly<Record<
  WorkshopRebaselineEnvironment,
  Readonly<{
    connection: WorkshopMigrationEnvironmentVariable;
    project: string;
  }>
>>);

export function counterpartEnvironment(
  environment: WorkshopRebaselineEnvironment,
): WorkshopRebaselineEnvironment {
  return environment === 'preview' ? 'production' : 'preview';
}

export function createWorkshopRebaselineApplySequence(
  environment: WorkshopRebaselineEnvironment,
): readonly string[] {
  return Object.freeze([
    'adjacent-read-only-preflight',
    `confirm-${environment}-is-stopped`,
    'verify-no-workflows-or-transactions',
    `enumerate-exact-${environment}-bucket-objects`,
    `purge-exact-${environment}-external-objects`,
    'verify-external-object-namespaces-empty',
    `destructive-${environment}-database-rebaseline`,
    'fresh-apply-baseline-and-integrity',
    'verify-journal-idempotence-and-catalog',
    'rebuild-empty-registry',
    'reverify-database-registry-and-objects',
    `cloudflare-${environment}-deployment-dry-run`,
    `deploy-current-commit-to-${environment}`,
    'health-readiness-registry-and-log-smoke',
    `resume-${environment}-after-smoke`,
  ]);
}

export function createWorkshopRebaselineFailureBoundaries(
  environment: WorkshopRebaselineEnvironment,
): readonly Readonly<{ after: string; action: string }>[] {
  const counterpart = counterpartEnvironment(environment);
  return Object.freeze([
    Object.freeze({
      after: 'external-object-purge-failure',
      action: 'stop-before-database-rebaseline-and-preserve-database-ledgers',
    }),
    Object.freeze({
      after: 'database-rebaseline-or-catalog-verification-failure',
      action: `keep-${environment}-stopped-and-forbid-deployment`,
    }),
    Object.freeze({
      after: 'registry-rebuild-failure',
      action: `keep-${environment}-stopped`,
    }),
    Object.freeze({
      after: `${environment}-deployment-failure`,
      action: `keep-${environment}-stopped-without-touching-${counterpart}-or-another-database`,
    }),
    Object.freeze({
      after: 'external-object-or-database-destruction',
      action: 'treat-loss-as-irreversible-and-recover-only-from-an-explicit-backup',
    }),
  ]);
}

export type WorkshopRebaselineMode = 'apply' | 'dry-run';

export type WorkshopRebaselineCommand = Readonly<{
  mode: WorkshopRebaselineMode;
}>;

export type WorkshopRebaselineLineage =
  | 'current-target'
  | 'known-source'
  | 'unknown';

export type WorkshopRebaselineDisposition =
  | 'blocked'
  | 'idempotent-verify-only'
  | 'rebaseline-plan-ready';

export type WorkshopRebaselineGateInput = Readonly<{
  collectionBlockers: readonly string[];
  identity: Readonly<{
    environment: string | null;
    platform: string | null;
    neonProjectId: string | null;
    databaseName: string | null;
    endpointId: string | null;
    roleName: string | null;
    cloudflareAccountId: string | null;
    cloudflareWorkerName: string | null;
    cloudflareProviderReadbackExact: boolean;
    bucketsResolvedExactly: boolean;
    counterpartIdentityCollision: boolean;
  }>;
  database: Readonly<{
    journalRows: readonly FullRecordedMigrationJournalRow[];
    catalogManifestSha256: string | null;
    catalogTableCount: number | null;
    catalogObjectCount: number | null;
    nonIdleClientConnections: number | null;
    openTransactions: number | null;
    nonTerminalWorkCount: number | null;
    counterpartLedgerRowCount: number | null;
  }>;
  cloudflare: Readonly<{
    activeWorkflowCount: number | null;
  }>;
  capabilities: Readonly<{
    exactPurgeInventory: 'unavailable' | 'verified';
    emptyRegistryRebuild: 'available' | 'unavailable';
  }>;
  expected: Readonly<{
    sourceJournalRows: readonly FullRecordedMigrationJournalRow[];
    targetJournalRows: readonly FullRecordedMigrationJournalRow[];
    targetCatalogManifestSha256: string;
    targetCatalogTableCount: number;
  }>;
}>;

export type WorkshopRebaselineGateResult = Readonly<{
  lineage: WorkshopRebaselineLineage;
  disposition: WorkshopRebaselineDisposition;
  blockers: readonly string[];
}>;

export function parseWorkshopRebaselineArguments(
  environment: WorkshopRebaselineEnvironment,
  arguments_: readonly string[],
): WorkshopRebaselineCommand {
  const commandArguments = arguments_[0] === '--'
    ? arguments_.slice(1)
    : arguments_;
  if (commandArguments.length === 0) {
    return Object.freeze({ mode: 'dry-run' });
  }
  if (commandArguments.length === 1 && commandArguments[0] === '--apply') {
    return Object.freeze({ mode: 'apply' });
  }
  throw new Error(
    `Usage: pnpm workshop:db:rebaseline:${environment} [--apply]`,
  );
}

function exactRows(
  actual: readonly FullRecordedMigrationJournalRow[],
  expected: readonly FullRecordedMigrationJournalRow[],
): boolean {
  const project = (rows: readonly FullRecordedMigrationJournalRow[]) => (
    rows.map(({ id, hash, createdAt }) => ({ id, hash, createdAt }))
  );
  return JSON.stringify(project(actual)) === JSON.stringify(project(expected));
}

function pushIf(
  blockers: string[],
  condition: boolean,
  blocker: string,
): void {
  if (condition) blockers.push(blocker);
}

export function evaluateWorkshopRebaselineGates(
  target: WorkshopRebaselineTarget,
  input: WorkshopRebaselineGateInput,
): WorkshopRebaselineGateResult {
  const sourceJournal = exactRows(
    input.database.journalRows,
    input.expected.sourceJournalRows,
  );
  const targetJournal = exactRows(
    input.database.journalRows,
    input.expected.targetJournalRows,
  );
  const sourceCatalog = input.database.catalogManifestSha256
      === target.sourceCatalog.manifestSha256
    && input.database.catalogTableCount === target.sourceCatalog.tableCount
    && input.database.catalogObjectCount === target.sourceCatalog.objectCount;
  const targetCatalog = input.database.catalogManifestSha256
      === input.expected.targetCatalogManifestSha256
    && input.database.catalogTableCount === input.expected.targetCatalogTableCount;
  const lineage: WorkshopRebaselineLineage = sourceJournal && sourceCatalog
    ? 'known-source'
    : targetJournal && targetCatalog
      ? 'current-target'
      : 'unknown';

  const blockers = [...input.collectionBlockers];
  pushIf(
    blockers,
    input.identity.environment !== target.environment,
    'TARGET_ENVIRONMENT_MISMATCH',
  );
  pushIf(
    blockers,
    input.identity.platform !== target.platform,
    'TARGET_PLATFORM_MISMATCH',
  );
  pushIf(
    blockers,
    input.identity.neonProjectId !== target.neonProjectId,
    'NEON_PROJECT_IDENTITY_MISMATCH',
  );
  pushIf(
    blockers,
    input.identity.databaseName !== target.databaseName,
    'NEON_DATABASE_IDENTITY_MISMATCH',
  );
  pushIf(
    blockers,
    input.identity.endpointId === null || input.identity.roleName === null,
    'NEON_CONNECTION_IDENTITY_UNRESOLVED',
  );
  pushIf(
    blockers,
    input.identity.cloudflareAccountId === null
      || input.identity.cloudflareWorkerName !== target.cloudflare.workerName
      || !input.identity.cloudflareProviderReadbackExact,
    'CLOUDFLARE_TARGET_IDENTITY_UNRESOLVED',
  );
  pushIf(
    blockers,
    !input.identity.bucketsResolvedExactly,
    'CLOUDFLARE_TARGET_BUCKETS_UNRESOLVED',
  );
  pushIf(
    blockers,
    input.identity.counterpartIdentityCollision,
    'COUNTERPART_IDENTITY_COLLISION',
  );
  pushIf(
    blockers,
    input.database.counterpartLedgerRowCount !== 0,
    'DATABASE_HAS_COUNTERPART_EXTERNAL_OBJECT_LEDGER',
  );
  pushIf(blockers, lineage === 'unknown', 'JOURNAL_OR_CATALOG_LINEAGE_UNKNOWN');

  const identityBlockerCount = blockers.length;
  if (lineage === 'current-target' && identityBlockerCount === 0) {
    return Object.freeze({
      lineage,
      disposition: 'idempotent-verify-only',
      blockers: Object.freeze([]),
    });
  }

  if (lineage === 'known-source') {
    pushIf(
      blockers,
      input.database.nonIdleClientConnections !== 0,
      'DATABASE_HAS_NON_IDLE_CLIENT_CONNECTIONS',
    );
    pushIf(
      blockers,
      input.database.openTransactions !== 0,
      'DATABASE_HAS_OPEN_TRANSACTIONS',
    );
    pushIf(
      blockers,
      input.database.nonTerminalWorkCount !== 0,
      'DATABASE_HAS_NONTERMINAL_WORK',
    );
    pushIf(
      blockers,
      input.cloudflare.activeWorkflowCount !== 0,
      'CLOUDFLARE_HAS_ACTIVE_WORKFLOWS',
    );
    pushIf(
      blockers,
      input.capabilities.exactPurgeInventory !== 'verified',
      'EXACT_EXTERNAL_OBJECT_PURGE_UNAVAILABLE',
    );
    pushIf(
      blockers,
      input.capabilities.emptyRegistryRebuild !== 'available',
      'EMPTY_REGISTRY_REBUILD_UNAVAILABLE',
    );
  }

  const uniqueBlockers = Object.freeze([...new Set(blockers)].sort());
  return Object.freeze({
    lineage,
    disposition: uniqueBlockers.length === 0
      ? 'rebaseline-plan-ready'
      : 'blocked',
    blockers: uniqueBlockers,
  });
}
