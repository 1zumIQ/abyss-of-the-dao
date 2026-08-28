import type {
  WorkshopMigrationEnvironmentVariable,
} from './drizzle-config';
import type {
  FullRecordedMigrationJournalRow,
} from './migration-plumbing';

export type WorkshopRebaselineEnvironment = 'preview' | 'production';

export const workshopRebaselineRegistryTableNames = Object.freeze([
  'workshop_registry_heads',
  'workshop_registry_objects',
  'workshop_registry_publication_requests',
  'workshop_registry_snapshots',
] as const);

export type WorkshopRebaselineTarget = Readonly<{
  environment: WorkshopRebaselineEnvironment;
  platform: 'cloudflare';
  neonProjectId: string;
  databaseName: string;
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

export function workshopRebaselineReadinessContract(
  environment: WorkshopRebaselineEnvironment,
): Readonly<{
  expectedStatus: 204 | 404;
  credentialRequired: boolean;
}> {
  return environment === 'production'
    ? Object.freeze({ expectedStatus: 204, credentialRequired: true })
    : Object.freeze({ expectedStatus: 404, credentialRequired: false });
}

export function createWorkshopRebaselineApplySequence(
  environment: WorkshopRebaselineEnvironment,
): readonly string[] {
  return Object.freeze([
    'adjacent-read-only-preflight',
    `acquire-unique-${environment}-operator-lock`,
    'establish-persistent-database-read-only-fence',
    'drain-issued-upload-grants',
    'verify-no-workflows-or-transactions',
    `enumerate-exact-${environment}-bucket-objects`,
    `purge-exact-${environment}-external-objects`,
    'verify-external-object-namespaces-empty',
    `destructive-${environment}-database-rebaseline`,
    'fresh-apply-current-lineage',
    'verify-journal-idempotence-and-catalog',
    `require-compatible-${environment}-worker-version`,
    'publish-and-certify-empty-registry',
    'reverify-database-registry-and-objects',
    'health-readiness-registry-and-log-smoke',
    `release-${environment}-write-fence-after-smoke`,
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
      after: 'registry-publication-failure',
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
  operation: 'asset-in-place' | 'destructive-reset';
  allowRegistryUnready: boolean;
}>;

export type WorkshopRebaselineLineage =
  | 'current-target'
  | 'empty-reset-checkpoint'
  | 'reset-source'
  | 'target-prefix-checkpoint'
  | 'unknown';

export type WorkshopRebaselineOperationalState =
  | 'complete'
  | 'database-baseline-complete'
  | 'database-reset-checkpoint'
  | 'not-started'
  | 'purge-complete'
  | 'purge-in-progress'
  | 'unsafe';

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
    businessRowCount: number | null;
    nonIdleClientConnections: number | null;
    openTransactions: number | null;
    nonTerminalWorkCount: number | null;
    counterpartLedgerRowCount: number | null;
  }>;
  cloudflare: Readonly<{
    activeWorkflowCount: number | null;
    workerDeploymentCompatible: boolean | null;
  }>;
  storage: Readonly<{
    publicObjectCount: number | null;
    privateObjectCount: number | null;
    certifiedEmptyRegistry: boolean;
    currentInventoryIsControlSubset: boolean;
  }>;
  control: Readonly<{
    present: boolean;
    targetMatches: boolean;
    databaseDefaultReadOnly: 'off' | 'on' | 'unknown';
    guardFunctionExists: boolean;
    guardTriggerCount: number;
    currentRoleOverrideCount: number | null;
  }>;
  capabilities: Readonly<{
    exactPurgeInventory: 'unavailable' | 'verified';
  }>;
  expected: Readonly<{
    targetJournalRows: readonly FullRecordedMigrationJournalRow[];
    targetCatalogManifestSha256: string;
    targetCatalogTableCount: number;
  }>;
}>;

export type WorkshopRebaselineGateResult = Readonly<{
  lineage: WorkshopRebaselineLineage;
  state: WorkshopRebaselineOperationalState;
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
  const flags = new Set(commandArguments);
  const invalid = flags.size !== commandArguments.length
    || [...flags].some((flag) => ![
      '--allow-registry-unready',
      '--apply',
      '--destructive-reset',
    ].includes(flag))
    || flags.has('--allow-registry-unready')
      && (
        environment !== 'production'
        || !flags.has('--apply')
        || !flags.has('--destructive-reset')
      );
  if (invalid) throw new Error(
    `Usage: pnpm workshop:db:rebaseline:${environment} [--apply] [--destructive-reset${
      environment === 'production' ? ' [--allow-registry-unready]' : ''
    }]`,
  );
  return Object.freeze({
    mode: flags.has('--apply') ? 'apply' : 'dry-run',
    operation: flags.has('--destructive-reset')
      ? 'destructive-reset'
      : 'asset-in-place',
    allowRegistryUnready: flags.has('--allow-registry-unready'),
  });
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

function prefixRows(
  actual: readonly FullRecordedMigrationJournalRow[],
  expected: readonly FullRecordedMigrationJournalRow[],
): boolean {
  return actual.length < expected.length
    && exactRows(actual, expected.slice(0, actual.length));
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
  const targetJournal = exactRows(
    input.database.journalRows,
    input.expected.targetJournalRows,
  );
  const targetCatalog = input.database.catalogManifestSha256
      === input.expected.targetCatalogManifestSha256
    && input.database.catalogTableCount === input.expected.targetCatalogTableCount;
  const storageEmpty = input.storage.publicObjectCount === 0
    && input.storage.privateObjectCount === 0;
  const emptyReset = input.database.journalRows.length === 0
    && input.database.catalogTableCount === 0
    && input.database.catalogObjectCount === 0;
  const targetPrefix = input.database.journalRows.length > 0
    && prefixRows(
      input.database.journalRows,
      input.expected.targetJournalRows,
    );
  const resumableTargetPrefix = targetPrefix
    && input.database.businessRowCount === 0
    && storageEmpty;
  const resetSource = input.database.catalogObjectCount !== null
    && input.database.catalogObjectCount > 0
    && input.database.catalogTableCount !== null
    && input.database.catalogTableCount > 0;
  const lineage: WorkshopRebaselineLineage = targetJournal && targetCatalog
      ? 'current-target'
      : emptyReset
        ? 'empty-reset-checkpoint'
        : resumableTargetPrefix
          ? 'target-prefix-checkpoint'
          : resetSource
            ? 'reset-source'
            : 'unknown';

  let state: WorkshopRebaselineOperationalState = 'unsafe';
  if (lineage === 'reset-source') {
    state = storageEmpty
      ? 'purge-complete'
      : input.control.present
        ? 'purge-in-progress'
        : 'not-started';
  } else if (lineage === 'current-target') {
    state = input.storage.certifiedEmptyRegistry
      ? 'complete'
      : input.database.businessRowCount === 0 && storageEmpty
        ? 'database-baseline-complete'
        : input.control.present
          ? storageEmpty
            ? 'purge-complete'
            : 'purge-in-progress'
          : 'not-started';
  } else if (
    lineage === 'empty-reset-checkpoint'
    || lineage === 'target-prefix-checkpoint'
  ) {
    state = storageEmpty ? 'database-reset-checkpoint' : 'unsafe';
  }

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
  pushIf(
    blockers,
    lineage === 'current-target'
      && (state === 'database-baseline-complete' || state === 'complete')
      && input.cloudflare.workerDeploymentCompatible !== true,
    'COMPATIBLE_WORKER_DEPLOYMENT_REQUIRED',
  );
  pushIf(
    blockers,
    input.control.currentRoleOverrideCount !== 0,
    'DATABASE_ROLE_OVERRIDES_READ_ONLY_FENCE',
  );
  pushIf(
    blockers,
    input.control.present && !input.control.targetMatches,
    'REBASELINE_CONTROL_TARGET_MISMATCH',
  );
  pushIf(
    blockers,
    input.control.present && !input.storage.currentInventoryIsControlSubset,
    'R2_INVENTORY_NOT_CONTROL_SUBSET',
  );
  pushIf(
    blockers,
    state === 'unsafe',
    'REBASELINE_INTERMEDIATE_STATE_UNSAFE',
  );
  pushIf(
    blockers,
    (lineage === 'empty-reset-checkpoint'
      || lineage === 'target-prefix-checkpoint')
      && (!input.control.present
        || input.control.databaseDefaultReadOnly !== 'on'),
    'RESET_CHECKPOINT_HAS_NO_OWNED_WRITE_FENCE',
  );
  pushIf(
    blockers,
    input.control.present
      && input.control.databaseDefaultReadOnly === 'off'
      && !(input.control.guardFunctionExists
        && input.control.guardTriggerCount > 0),
    'PERSISTENT_WRITE_FENCE_IS_INCOMPLETE',
  );

  const identityBlockerCount = blockers.length;
  if (
    state === 'complete'
    && !input.control.present
    && input.control.databaseDefaultReadOnly === 'off'
    && identityBlockerCount === 0
  ) {
    return Object.freeze({
      lineage,
      state,
      disposition: 'idempotent-verify-only',
      blockers: Object.freeze([]),
    });
  }

  if (state === 'not-started' || state === 'purge-in-progress') {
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
      input.cloudflare.activeWorkflowCount !== 0,
      'CLOUDFLARE_HAS_ACTIVE_WORKFLOWS',
    );
    pushIf(
      blockers,
      input.capabilities.exactPurgeInventory !== 'verified',
      'EXACT_EXTERNAL_OBJECT_PURGE_UNAVAILABLE',
    );
  }

  const uniqueBlockers = Object.freeze([...new Set(blockers)].sort());
  return Object.freeze({
    lineage,
    state,
    disposition: uniqueBlockers.length === 0
      ? 'rebaseline-plan-ready'
      : 'blocked',
    blockers: uniqueBlockers,
  });
}
