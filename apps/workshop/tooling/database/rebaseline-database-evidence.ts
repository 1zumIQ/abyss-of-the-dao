import { createHash } from 'node:crypto';

import { z } from 'zod';

import {
  fingerprintRecordedMigrationJournal,
  workshopMigrationJournalSql,
  type FullRecordedMigrationJournalRow,
} from './migration-plumbing';
import {
  counterpartEnvironment,
  type WorkshopRebaselineEnvironment,
} from './rebaseline-contract';
import { wrapWorkshopRebaselineError } from './rebaseline-errors';

export type WorkshopRebaselineDatabaseSession = Readonly<{
  query(
    text: string,
    values?: readonly unknown[],
  ): Promise<Readonly<{ rows: readonly unknown[] }>>;
}>;

const databaseIdentifierSchema = z.string().regex(/^[a-z_][a-z0-9_]*$/u);
const workshopTableSchema = z.string().regex(/^workshop_[a-z0-9_]+$/u);
const pathnameSchema = z.string().min(1).max(4_096).superRefine(
  (value, context) => {
    if (
      value.startsWith('/')
      || value.includes('\0')
      || value.split('/').some((part) => part === '' || part === '..' || part === '.')
    ) {
      context.addIssue({ code: 'custom', message: 'Invalid object pathname' });
    }
  },
);
const decimalSchema = z.string().regex(/^(0|[1-9][0-9]*)$/u);
const journalRowSchema = z.object({
  id: z.string().regex(/^[1-9][0-9]*$/u),
  hash: z.string().regex(/^[0-9a-f]{64}$/u),
  createdAt: z.string().regex(/^[1-9][0-9]*$/u),
}).strict();
const statusRowSchema = z.object({
  status: z.string().min(1).max(64),
  count: decimalSchema,
}).strict();
const columnRowSchema = z.object({
  tableName: workshopTableSchema,
  columnName: databaseIdentifierSchema,
}).strict();
const ledgerRowSchema = z.object({
  pathname: pathnameSchema,
  environment: z.string().nullable(),
  store: z.string().nullable(),
  storeIdentity: z.string().nullable(),
  byteLength: decimalSchema.nullable(),
}).strict();
const registrySummaryRowSchema = z.object({
  headCount: decimalSchema,
  snapshotCount: decimalSchema,
  descriptorCount: decimalSchema,
  indexObjectCount: decimalSchema,
  releaseStateCount: decimalSchema,
  publicationRequestCount: decimalSchema,
}).strict();

const journalStateSql = `
SELECT to_regclass('drizzle.__workshop_migrations') IS NOT NULL AS "exists"
`;
const journalStateSchema = z.object({ exists: z.boolean() }).strict();
const pathnameColumnsSql = `
SELECT
  column_row.table_name AS "tableName",
  column_row.column_name AS "columnName"
FROM information_schema.columns AS column_row
WHERE column_row.table_schema = 'public'
  AND column_row.table_name LIKE 'workshop\\_%' ESCAPE '\\'
  AND (
    column_row.column_name = 'pathname'
    OR column_row.column_name LIKE '%\\_pathname' ESCAPE '\\'
  )
ORDER BY column_row.table_name, column_row.ordinal_position
`;
const allColumnsSql = `
SELECT
  column_row.table_name AS "tableName",
  column_row.column_name AS "columnName"
FROM information_schema.columns AS column_row
WHERE column_row.table_schema = 'public'
  AND column_row.table_name LIKE 'workshop\\_%' ESCAPE '\\'
ORDER BY column_row.table_name, column_row.ordinal_position
`;
const registrySummarySql = `
SELECT
  (SELECT count(*)::text FROM public.workshop_registry_heads) AS "headCount",
  (SELECT count(*)::text FROM public.workshop_registry_snapshots) AS "snapshotCount",
  (
    SELECT count(*)::text
    FROM public.workshop_registry_snapshots
    WHERE descriptor_envelope IS NOT NULL
  ) AS "descriptorCount",
  (
    SELECT count(*)::text
    FROM public.workshop_registry_objects
    WHERE kind::text = 'index'
  ) AS "indexObjectCount",
  (
    SELECT count(*)::text
    FROM public.workshop_package_release_registry_states
  ) AS "releaseStateCount",
  (
    SELECT count(*)::text
    FROM public.workshop_registry_publication_requests
  ) AS "publicationRequestCount"
`;

const nonTerminalRules = Object.freeze([
  Object.freeze({
    subsystem: 'validation',
    table: 'workshop_validation_runs',
    statuses: Object.freeze(['queued', 'running']),
  }),
  Object.freeze({
    subsystem: 'publication',
    table: 'workshop_release_publications',
    statuses: Object.freeze(['pending', 'running']),
  }),
  Object.freeze({
    subsystem: 'publication',
    table: 'workshop_publication_attempts',
    statuses: Object.freeze(['pending', 'running']),
  }),
  Object.freeze({
    subsystem: 'publication',
    table: 'workshop_release_publication_objects',
    statuses: Object.freeze(['planned', 'written']),
  }),
  Object.freeze({
    subsystem: 'registry',
    table: 'workshop_registry_publication_requests',
    statuses: Object.freeze(['pending', 'running']),
  }),
  Object.freeze({
    subsystem: 'registry',
    table: 'workshop_registry_objects',
    statuses: Object.freeze(['planned', 'written']),
  }),
  Object.freeze({
    subsystem: 'registry',
    table: 'workshop_registry_snapshots',
    statuses: Object.freeze(['building', 'ready']),
  }),
  Object.freeze({
    subsystem: 'image',
    table: 'workshop_image_upload_intents',
    column: 'state',
    statuses: Object.freeze(['reserved', 'uploaded', 'processing']),
  }),
  Object.freeze({
    subsystem: 'image',
    table: 'workshop_private_image_objects',
    column: 'state',
    statuses: Object.freeze(['planned', 'pending_delete', 'abandoning']),
  }),
  Object.freeze({
    subsystem: 'cleanup',
    table: 'workshop_blob_cleanup_batches',
    statuses: Object.freeze(['waiting_for_workflows', 'pending', 'running']),
  }),
  Object.freeze({
    subsystem: 'cleanup',
    table: 'workshop_blob_cleanup_items',
    statuses: Object.freeze(['pending', 'deleting']),
  }),
  Object.freeze({
    subsystem: 'cleanup',
    table: 'workshop_blob_cleanup_runs',
    statuses: Object.freeze(['active']),
  }),
  Object.freeze({
    subsystem: 'publication',
    table: 'workshop_package_version_workflows',
    statuses: Object.freeze(['publishing']),
  }),
] as const);

export type WorkshopRebaselineNonTerminalEvidence = Readonly<{
  subsystem: string;
  table: string;
  nonTerminalStatuses: readonly string[];
  statuses: readonly Readonly<{ status: string; count: number }>[];
  nonTerminalCount: number;
}>;

export type WorkshopRebaselineExternalObjectLedgerEvidence = Readonly<{
  table: string;
  column: string;
  rowCount: number;
  distinctPathnameCount: number;
  pathnameFingerprintSha256: string;
  knownByteRowCount: number;
  totalKnownBytes: number;
  environments: readonly string[];
  stores: readonly string[];
  storeIdentities: readonly string[];
}>;

export type WorkshopRebaselineDatabaseEvidence = Readonly<{
  journalRows: readonly FullRecordedMigrationJournalRow[];
  journalFingerprintSha256: string;
  nonTerminal: readonly WorkshopRebaselineNonTerminalEvidence[];
  nonTerminalWorkCount: number;
  externalObjectLedgers: readonly WorkshopRebaselineExternalObjectLedgerEvidence[];
  externalObjectLedgerRowCount: number;
  distinctExternalObjectCount: number;
  externalObjectFingerprintSha256: string;
  counterpartLedgerRowCount: number;
  registry: Readonly<{
    headCount: number;
    snapshotCount: number;
    descriptorCount: number;
    indexObjectCount: number;
    releaseStateCount: number;
    publicationRequestCount: number;
  }>;
  authorizedObjects: Readonly<{
    public: readonly string[];
    private: readonly string[];
  }>;
}>;

function quoteIdentifier(identifier: string): string {
  return `"${databaseIdentifierSchema.parse(identifier)}"`;
}

function safeCount(value: string): number {
  const number = Number(decimalSchema.parse(value));
  if (!Number.isSafeInteger(number)) {
    throw new Error('Workshop rebaseline database count is unsafe');
  }
  return number;
}

function sha256(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(value), 'utf8')
    .digest('hex');
}

async function databaseEvidenceStage<T>(
  environment: WorkshopRebaselineEnvironment,
  code: string,
  action: () => T | Promise<T>,
): Promise<T> {
  try {
    return await action();
  } catch (error) {
    const failureCode = `WORKSHOP_${environment.toUpperCase()}_DATABASE_${code}`;
    throw wrapWorkshopRebaselineError(error, {
      code: failureCode,
      stage: failureCode,
    });
  }
}

function byteColumn(
  pathnameColumn: string,
  availableColumns: ReadonlySet<string>,
): string | null {
  const stem = pathnameColumn === 'pathname'
    ? ''
    : pathnameColumn.slice(0, -'_pathname'.length);
  const candidates = [
    stem === '' ? 'byte_length' : `${stem}_byte_length`,
    ...(stem === 'quarantine'
      ? ['uploaded_byte_length', 'declared_byte_length']
      : []),
  ];
  return candidates.find((candidate) => availableColumns.has(candidate)) ?? null;
}

const storeIdentitiesByEnvironment = Object.freeze({
  preview: new Set([
    'workshop-preview-blob-private',
    'workshop-preview-blob-public',
  ]),
  production: new Set([
    'workshop-blob-private',
    'workshop-blob-public',
  ]),
} satisfies Readonly<Record<
  WorkshopRebaselineEnvironment,
  ReadonlySet<string>
>>);

function companionColumn(
  pathnameColumn: string,
  availableColumns: ReadonlySet<string>,
  suffix: string,
): string | null {
  const stem = pathnameColumn === 'pathname'
    ? ''
    : pathnameColumn.slice(0, -'_pathname'.length);
  const candidates = [
    stem === '' ? suffix : `${stem}_${suffix}`,
    suffix,
  ];
  return candidates.find((candidate) => availableColumns.has(candidate)) ?? null;
}

function bucketForLedgerRow(
  table: string,
  column: string,
  row: z.infer<typeof ledgerRowSchema>,
): 'private' | 'public' {
  if (row.store === 'private') return 'private';
  if (row.store === 'public') return 'public';
  if (row.storeIdentity?.includes('private')) return 'private';
  if (row.storeIdentity?.includes('public')) return 'public';
  if (column === 'quarantine_pathname'
    || table === 'workshop_private_image_objects') {
    return 'private';
  }
  if (
    table === 'workshop_blob_cleanup_items'
    || table === 'workshop_package_release_assets'
    || table === 'workshop_package_releases'
    || table === 'workshop_registry_heads'
    || table === 'workshop_registry_objects'
    || table === 'workshop_registry_snapshots'
    || table === 'workshop_release_publication_objects'
  ) return 'public';
  throw new Error(
    `Workshop rebaseline cannot classify external ledger ${table}.${column}`,
  );
}

export async function readWorkshopRebaselineDatabaseEvidence(
  session: WorkshopRebaselineDatabaseSession,
  workshopTables: readonly string[],
  environment: WorkshopRebaselineEnvironment,
): Promise<WorkshopRebaselineDatabaseEvidence> {
  const readStage = <T>(
    code: string,
    action: () => T | Promise<T>,
  ) => databaseEvidenceStage(environment, code, action);
  const counterpart = counterpartEnvironment(environment);
  const knownTables = new Set(workshopTables.map((table) => (
    workshopTableSchema.parse(table)
  )));
  const journalStateRows = await readStage(
    'JOURNAL_STATE_FAILED',
    async () => (await session.query(journalStateSql)).rows,
  );
  if (journalStateRows.length !== 1) {
    throw new Error('Workshop rebaseline migration journal state is invalid');
  }
  const journalExists = journalStateSchema.parse(journalStateRows[0]).exists;
  if (!journalExists && knownTables.size !== 0) {
    throw new Error('Workshop rebaseline migration journal is missing');
  }
  const journalRows = journalExists
    ? await readStage(
        'JOURNAL_ROWS_FAILED',
        async () => Object.freeze((
          await session.query(workshopMigrationJournalSql)
        ).rows.map((row) => Object.freeze(journalRowSchema.parse(row)))),
      )
    : Object.freeze([]);

  // The reset transaction deliberately leaves no public Workshop object and
  // no journal before the two target migrations run. This exact empty state
  // is a recoverable checkpoint; any partially missing non-empty schema still
  // fails closed below.
  if (knownTables.size === 0) {
    const emptyFingerprint = sha256([]);
    return Object.freeze({
      journalRows,
      journalFingerprintSha256: fingerprintRecordedMigrationJournal(
        journalRows,
      ),
      nonTerminal: Object.freeze([]),
      nonTerminalWorkCount: 0,
      externalObjectLedgers: Object.freeze([]),
      externalObjectLedgerRowCount: 0,
      distinctExternalObjectCount: 0,
      externalObjectFingerprintSha256: emptyFingerprint,
      counterpartLedgerRowCount: 0,
      registry: Object.freeze({
        headCount: 0,
        snapshotCount: 0,
        descriptorCount: 0,
        indexObjectCount: 0,
        releaseStateCount: 0,
        publicationRequestCount: 0,
      }),
      authorizedObjects: Object.freeze({
        public: Object.freeze([]),
        private: Object.freeze([]),
      }),
    });
  }

  const nonTerminal: WorkshopRebaselineNonTerminalEvidence[] = [];
  let nonTerminalWorkCount = 0;
  for (const rule of nonTerminalRules) {
    if (!knownTables.has(rule.table)) {
      throw new Error(`Workshop rebaseline work table is missing: ${rule.table}`);
    }
    const statusColumn = 'column' in rule ? rule.column : 'status';
    const rows = await readStage(
      'NONTERMINAL_READ_FAILED',
      async () => (await session.query(`
SELECT ${quoteIdentifier(statusColumn)}::text AS "status", count(*)::text AS "count"
FROM public.${quoteIdentifier(rule.table)}
GROUP BY ${quoteIdentifier(statusColumn)}
ORDER BY ${quoteIdentifier(statusColumn)}
`)).rows.map((row) => statusRowSchema.parse(row)),
    );
    const statuses = rows.map(({ status, count }) => Object.freeze({
      status,
      count: safeCount(count),
    }));
    const nonTerminalStatuses = new Set<string>(rule.statuses);
    const active = statuses.reduce((total, row) => (
      total + (nonTerminalStatuses.has(row.status) ? row.count : 0)
    ), 0);
    nonTerminalWorkCount += active;
    nonTerminal.push(Object.freeze({
      subsystem: rule.subsystem,
      table: rule.table,
      nonTerminalStatuses: rule.statuses,
      statuses: Object.freeze(statuses),
      nonTerminalCount: active,
    }));
  }
  if (!Number.isSafeInteger(nonTerminalWorkCount)) {
    throw new Error('Workshop rebaseline nonterminal work count is unsafe');
  }

  const pathnameColumns = await readStage(
    'EXTERNAL_LEDGER_CATALOG_FAILED',
    async () => (await session.query(pathnameColumnsSql)).rows
      .map((row) => columnRowSchema.parse(row))
      .filter(({ tableName }) => knownTables.has(tableName)),
  );
  const columnsByTable = new Map<string, Set<string>>();
  const allColumns = await readStage(
    'COLUMN_CATALOG_FAILED',
    async () => (await session.query(allColumnsSql)).rows.map(
      (input) => columnRowSchema.parse(input),
    ),
  );
  for (const row of allColumns) {
    const columns = columnsByTable.get(row.tableName) ?? new Set<string>();
    columns.add(row.columnName);
    columnsByTable.set(row.tableName, columns);
  }

  const authorized = {
    public: new Set<string>(),
    private: new Set<string>(),
  };
  const bucketByPathname = new Map<string, 'private' | 'public'>();
  const ledgers: WorkshopRebaselineExternalObjectLedgerEvidence[] = [];
  let externalObjectLedgerRowCount = 0;
  let counterpartLedgerRowCount = 0;
  for (const { tableName, columnName } of pathnameColumns) {
    const columns = columnsByTable.get(tableName);
    if (columns === undefined) {
      throw new Error('Workshop rebaseline ledger catalog is incomplete');
    }
    const sizeColumn = byteColumn(columnName, columns);
    const environmentColumn = companionColumn(
      columnName,
      columns,
      'environment',
    );
    const storeColumn = companionColumn(columnName, columns, 'store');
    const storeIdentityColumn = companionColumn(
      columnName,
      columns,
      'store_identity',
    );
    const select = [
      `${quoteIdentifier(columnName)}::text AS "pathname"`,
      environmentColumn !== null
        ? `${quoteIdentifier(environmentColumn)}::text AS "environment"`
        : 'NULL::text AS "environment"',
      storeColumn !== null
        ? `${quoteIdentifier(storeColumn)}::text AS "store"`
        : 'NULL::text AS "store"',
      storeIdentityColumn !== null
        ? `${quoteIdentifier(storeIdentityColumn)}::text AS "storeIdentity"`
        : 'NULL::text AS "storeIdentity"',
      sizeColumn === null
        ? 'NULL::text AS "byteLength"'
        : `${quoteIdentifier(sizeColumn)}::text AS "byteLength"`,
    ];
    const rows = await readStage(
      'EXTERNAL_LEDGER_READ_FAILED',
      async () => (await session.query(`
SELECT ${select.join(', ')}
FROM public.${quoteIdentifier(tableName)}
WHERE ${quoteIdentifier(columnName)} IS NOT NULL
ORDER BY ${quoteIdentifier(columnName)}
`)).rows.map((row) => ledgerRowSchema.parse(row)),
    );
    const distinctPathnames = [...new Set(rows.map(({ pathname }) => pathname))]
      .sort();
    const environments = [...new Set(rows.flatMap(
      ({ environment }) => environment === null ? [] : [environment],
    ))].sort();
    const stores = [...new Set(rows.flatMap(
      ({ store }) => store === null ? [] : [store],
    ))].sort();
    const observedStoreIdentities = [...new Set(rows.flatMap(
      ({ storeIdentity }) => storeIdentity === null ? [] : [storeIdentity],
    ))].sort();
    const knownBytes = rows.flatMap(({ byteLength }) => (
      byteLength === null ? [] : [safeCount(byteLength)]
    ));
    const totalKnownBytes = knownBytes.reduce((total, value) => total + value, 0);
    if (!Number.isSafeInteger(totalKnownBytes)) {
      throw new Error('Workshop rebaseline ledger byte count is unsafe');
    }
    for (const row of rows) {
      if (
        row.environment === counterpart
        || (row.storeIdentity !== null
          && storeIdentitiesByEnvironment[counterpart].has(row.storeIdentity))
      ) counterpartLedgerRowCount += 1;
      const bucket = bucketForLedgerRow(tableName, columnName, row);
      const previousBucket = bucketByPathname.get(row.pathname);
      if (previousBucket !== undefined && previousBucket !== bucket) {
        throw new Error('Workshop rebaseline ledger assigns one object to two buckets');
      }
      bucketByPathname.set(row.pathname, bucket);
      authorized[bucket].add(row.pathname);
    }
    externalObjectLedgerRowCount += rows.length;
    ledgers.push(Object.freeze({
      table: tableName,
      column: columnName,
      rowCount: rows.length,
      distinctPathnameCount: distinctPathnames.length,
      pathnameFingerprintSha256: sha256(distinctPathnames),
      knownByteRowCount: knownBytes.length,
      totalKnownBytes,
      environments: Object.freeze(environments),
      stores: Object.freeze(stores),
      storeIdentities: Object.freeze(observedStoreIdentities),
    }));
  }
  if (
    !Number.isSafeInteger(externalObjectLedgerRowCount)
    || !Number.isSafeInteger(counterpartLedgerRowCount)
  ) {
    throw new Error('Workshop rebaseline external object count is unsafe');
  }
  const publicObjects = Object.freeze([...authorized.public].sort());
  const privateObjects = Object.freeze([...authorized.private].sort());
  const allObjects = [...new Set([...publicObjects, ...privateObjects])].sort();
  const registrySummaryRows = await readStage(
    'REGISTRY_SUMMARY_FAILED',
    async () => (await session.query(registrySummarySql)).rows,
  );
  if (registrySummaryRows.length !== 1) {
    throw new Error('Workshop rebaseline Registry summary is incomplete');
  }
  const registrySummary = registrySummaryRowSchema.parse(registrySummaryRows[0]);
  return Object.freeze({
    journalRows,
    journalFingerprintSha256: fingerprintRecordedMigrationJournal(journalRows),
    nonTerminal: Object.freeze(nonTerminal),
    nonTerminalWorkCount,
    externalObjectLedgers: Object.freeze(ledgers),
    externalObjectLedgerRowCount,
    distinctExternalObjectCount: allObjects.length,
    externalObjectFingerprintSha256: sha256(allObjects),
    counterpartLedgerRowCount,
    registry: Object.freeze({
      headCount: safeCount(registrySummary.headCount),
      snapshotCount: safeCount(registrySummary.snapshotCount),
      descriptorCount: safeCount(registrySummary.descriptorCount),
      indexObjectCount: safeCount(registrySummary.indexObjectCount),
      releaseStateCount: safeCount(registrySummary.releaseStateCount),
      publicationRequestCount: safeCount(registrySummary.publicationRequestCount),
    }),
    authorizedObjects: Object.freeze({
      public: publicObjects,
      private: privateObjects,
    }),
  });
}
