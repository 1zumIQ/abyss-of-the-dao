import { createHash, randomUUID } from 'node:crypto';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

import {
  assertRecordedMigrationJournalExactMatch,
  buildPostgres17MigrationApplyScript,
  postgres17RelationNotNullConstraintSql,
  readPostgres17ServerVersion,
  readPostgres17WorkshopCatalog,
} from './migration-plumbing';
import {
  compareWorkshopCatalogManifests,
  createWorkshopCatalogManifest,
  normalizeWorkshopCatalogRuntimeOwnership,
  summarizeWorkshopCatalog,
  workshopFunctionSearchPathConfiguration,
} from '../testing/database-catalog';
import {
  workshopDatabaseCatalogManifestSha256,
  workshopDatabaseRuntimeCatalogManifestSha256,
} from './deployment-compatibility';
import {
  assertCatalogReaderProvenance,
  assertCatalogRuntimeProvenance,
  readCatalogRuntimeProvenance,
  type CatalogRuntimeProvenance,
} from '../testing/catalog-runtime-provenance';
import {
  readWorkshopConsolidationReference,
  type WorkshopConsolidationReference,
} from '../testing/database-consolidation-reference';
import {
  createPostgres17Database as createDatabase,
  executePostgres17Sql as executeSql,
  type LocalPostgres17ImageEvidence,
  queryPostgres17JsonRows as queryJsonRows,
  runLocalProcess as runProcess,
  startLocalPostgres17,
  stopLocalPostgres17,
} from './local-postgres17';
import { workshopMigrationTimeouts } from './safe-migration-runner';
import {
  workshopRebaselineDatabaseResetSql,
  workshopRebaselineRejectMutationFunctionSql,
  workshopRebaselineWriteGuardSql,
} from './rebaseline-operator';

const referenceDatabase = 'workshop_reference';
const candidateDatabase = 'workshop_candidate';
const migrationSchema = 'drizzle';
const migrationTable = '__workshop_migrations';

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(scriptDirectory, '../../../..');
const candidateMigrationsFolder = resolve(scriptDirectory, '../../drizzle');

const journalSchema = z.object({
  version: z.string(),
  dialect: z.literal('postgresql'),
  entries: z.array(z.object({
    idx: z.number().int().nonnegative(),
    version: z.string(),
    when: z.number().int().positive().safe(),
    tag: z.string().regex(/^\d{14}_[a-z0-9][a-z0-9_-]*$/u),
    breakpoints: z.boolean(),
  })),
});
const migrationJournalRowSchema = z.object({
  hash: z.string().regex(/^[0-9a-f]{64}$/u),
  created_at: z.string().regex(/^[0-9]+$/u),
});
const functionSecuritySchema = z.object({
  total: z.number().int().nonnegative(),
  invoker: z.number().int().nonnegative(),
  exact_search_path: z.number().int().nonnegative(),
});
const countSchema = z.object({
  count: z.number().int().nonnegative(),
});
const resetCheckpointSchema = z.object({
  workshop_object_count: z.number().int().nonnegative(),
  journal_exists: z.boolean(),
});
const writeGuardSchema = z.object({
  trigger_count: z.number().int().nonnegative(),
});

type Journal = z.infer<typeof journalSchema>;
type JournalEntry = Journal['entries'][number];
type Migration = Readonly<{
  entry: JournalEntry;
  hash: string;
  statements: readonly string[];
}>;
type JournalEvidence = Readonly<{
  firstApplyCount: number;
  firstApplyTransactionCount: number;
  secondApplyCount: number;
  recordedEntries: readonly z.infer<typeof migrationJournalRowSchema>[];
  recordedEntriesSha256: string;
}>;

function sha256(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}

async function readLocalCatalogProvenance(
  reference: WorkshopConsolidationReference,
): Promise<Readonly<{
  catalogReaderSha256: string;
  runtime: CatalogRuntimeProvenance;
}>> {
  const catalogReaderSha256 = await assertCatalogReaderProvenance(
    resolve(repositoryRoot, reference.generator.sourcePath),
    reference.generator.sourceSha256,
  );
  const runtime = await readCatalogRuntimeProvenance();
  assertCatalogRuntimeProvenance(runtime, reference.runtime);
  return { catalogReaderSha256, runtime };
}

async function readJournal(migrationsFolder: string): Promise<Journal> {
  const journal = journalSchema.parse(JSON.parse(
    await readFile(resolve(migrationsFolder, 'meta/_journal.json'), 'utf8'),
  ) as unknown);
  const tags = new Set<string>();
  journal.entries.forEach((entry, index) => {
    if (entry.idx !== index) {
      throw new Error(
        `Migration journal entry ${entry.tag} has idx ${entry.idx}, expected ${index}`,
      );
    }
    const previousEntry = journal.entries[index - 1];
    if (
      previousEntry !== undefined
      && entry.when <= previousEntry.when
    ) {
      throw new Error(
        `Migration journal entry ${entry.tag} does not advance its timestamp`,
      );
    }
    if (tags.has(entry.tag)) {
      throw new Error(`Migration journal repeats tag ${entry.tag}`);
    }
    tags.add(entry.tag);
  });
  return journal;
}

async function loadMigrations(
  migrationsFolder: string,
): Promise<readonly Migration[]> {
  const journal = await readJournal(migrationsFolder);
  const migrations: Migration[] = [];
  for (const entry of journal.entries) {
    const sql = await readFile(
      resolve(migrationsFolder, `${entry.tag}.sql`),
      'utf8',
    );
    migrations.push({
      entry,
      hash: sha256(sql),
      statements: sql.split('--> statement-breakpoint'),
    });
  }
  return migrations;
}

async function createInitialCandidateLineage(
  destination: string,
): Promise<void> {
  const candidateJournal = await readJournal(candidateMigrationsFolder);
  const entries = candidateJournal.entries.slice(0, 2);
  if (
    entries.length !== 2
    || entries[0]?.tag.endsWith('_workshop_database_baseline') !== true
    || entries[1]?.tag.endsWith('_workshop_database_integrity') !== true
  ) {
    throw new Error('Candidate initial rebaseline pair is missing or reordered');
  }

  await mkdir(resolve(destination, 'meta'), { recursive: true });
  await Promise.all(entries.map(({ tag }) => copyFile(
    resolve(candidateMigrationsFolder, `${tag}.sql`),
    resolve(destination, `${tag}.sql`),
  )));
  await writeFile(
    resolve(destination, 'meta/_journal.json'),
    `${JSON.stringify({
      ...candidateJournal,
      entries,
    }, null, 2)}\n`,
  );
}

async function extractReferenceLineage(
  temporaryDirectory: string,
  reference: WorkshopConsolidationReference,
): Promise<string> {
  const tree = await runProcess(
    'git',
    [
      'rev-parse',
      `${reference.source.commit}:apps/workshop/drizzle`,
    ],
    {
      cwd: repositoryRoot,
      label: 'Pinned migration tree lookup',
    },
  );
  if (tree.stdout.trim() !== reference.source.migrationsTreeOid) {
    throw new Error('Pinned reference migration tree does not match its fixture');
  }

  const archivePath = resolve(temporaryDirectory, 'reference-lineage.tar');
  await runProcess(
    'git',
    [
      'archive',
      '--format=tar',
      `--output=${archivePath}`,
      reference.source.commit,
      'apps/workshop/drizzle',
    ],
    {
      cwd: repositoryRoot,
      label: 'Pinned migration archive',
    },
  );
  await runProcess(
    'tar',
    ['-xf', archivePath, '-C', temporaryDirectory],
    { label: 'Pinned migration archive extraction' },
  );

  const migrationsFolder = resolve(
    temporaryDirectory,
    'apps/workshop/drizzle',
  );
  const sqlFileCount = (await readdir(migrationsFolder))
    .filter((name) => name.endsWith('.sql'))
    .length;
  if (sqlFileCount !== reference.source.sqlFileCount) {
    throw new Error(
      `Pinned reference has ${sqlFileCount} SQL files, expected ${
        reference.source.sqlFileCount
      }`,
    );
  }

  const journalBytes = await readFile(resolve(
    temporaryDirectory,
    reference.source.journal.path,
  ));
  if (sha256(journalBytes) !== reference.source.journal.sha256) {
    throw new Error('Pinned reference journal hash does not match its fixture');
  }
  const journal = await readJournal(migrationsFolder);
  if (journal.entries.length !== reference.source.journal.entryCount) {
    throw new Error(
      `Pinned reference has ${journal.entries.length} journal entries, expected ${
        reference.source.journal.entryCount
      }`,
    );
  }

  const waterlineBytes = await readFile(resolve(
    temporaryDirectory,
    reference.source.waterline.path,
  ));
  if (sha256(waterlineBytes) !== reference.source.waterline.sha256) {
    throw new Error('Pinned reference waterline hash does not match its fixture');
  }
  return migrationsFolder;
}

async function ensureMigrationJournal(
  containerId: string,
  database: string,
): Promise<void> {
  await executeSql(
    containerId,
    database,
    `
create schema if not exists ${migrationSchema};
create table if not exists ${migrationSchema}.${migrationTable} (
  id serial primary key,
  hash text not null,
  created_at bigint
);
`,
    `${database} Drizzle journal initialization`,
  );
}

async function applyPendingMigrations(
  containerId: string,
  database: string,
  migrations: readonly Migration[],
): Promise<Readonly<{
  appliedCount: number;
  transactionCount: number;
}>> {
  await ensureMigrationJournal(containerId, database);
  const latestRows = await queryJsonRows(
    containerId,
    database,
    `
select created_at::text as created_at
from ${migrationSchema}.${migrationTable}
order by created_at desc
limit 1
`,
    `${database} latest migration lookup`,
  );
  const latest = latestRows[0] === undefined
    ? undefined
    : migrationJournalRowSchema
      .pick({ created_at: true })
      .parse(latestRows[0]).created_at;
  const latestCreatedAt = latest === undefined ? undefined : BigInt(latest);
  const pending = migrations.filter(({ entry }) =>
    latestCreatedAt === undefined
    || BigInt(entry.when) > latestCreatedAt);
  if (pending.length === 0) {
    return { appliedCount: 0, transactionCount: 0 };
  }

  for (const migration of pending) {
    await executeSql(
      containerId,
      database,
      buildPostgres17MigrationApplyScript({
        migrationSchema,
        migrationTable,
        statements: migration.statements,
        hash: migration.hash,
        createdAt: String(migration.entry.when),
        timeouts: workshopMigrationTimeouts.baseline,
      }),
      `${database} migration ${migration.entry.tag} application`,
    );
  }
  return {
    appliedCount: pending.length,
    transactionCount: pending.length,
  };
}

async function readRecordedMigrationJournal(
  containerId: string,
  database: string,
): Promise<readonly z.infer<typeof migrationJournalRowSchema>[]> {
  const rows = await queryJsonRows(
    containerId,
    database,
    `
select hash, created_at::text as created_at
from ${migrationSchema}.${migrationTable}
order by created_at, id
`,
    `${database} recorded migration journal`,
  );
  return rows.map((row) => migrationJournalRowSchema.parse(row));
}

async function verifyMigrationJournal(
  containerId: string,
  database: string,
  migrations: readonly Migration[],
): Promise<JournalEvidence> {
  const firstApply = await applyPendingMigrations(
    containerId,
    database,
    migrations,
  );
  const firstApplyCount = firstApply.appliedCount;
  if (firstApplyCount !== migrations.length) {
    throw new Error(
      `${database} first apply ran ${firstApplyCount} migrations, expected ${
        migrations.length
      }`,
    );
  }

  const secondApply = await applyPendingMigrations(
    containerId,
    database,
    migrations,
  );
  const secondApplyCount = secondApply.appliedCount;
  if (secondApplyCount !== 0) {
    throw new Error(
      `${database} second apply unexpectedly ran ${secondApplyCount} migrations`,
    );
  }

  const recordedEntries = await readRecordedMigrationJournal(
    containerId,
    database,
  );
  assertRecordedMigrationJournalExactMatch(
    recordedEntries.map(({ hash, created_at }) => ({
      hash,
      createdAt: created_at,
    })),
    migrations.map(({ entry, hash }) => ({
      hash,
      createdAt: String(entry.when),
    })),
    `${database} Drizzle journal differs from its lineage`,
  );

  return {
    firstApplyCount,
    firstApplyTransactionCount: firstApply.transactionCount,
    secondApplyCount,
    recordedEntries,
    recordedEntriesSha256: sha256(
      recordedEntries.map((row) => JSON.stringify(row)).join('\n'),
    ),
  };
}

async function readCandidateFunctionSecurity(
  containerId: string,
  expectedCount: number,
): Promise<z.infer<typeof functionSecuritySchema>> {
  const rows = await queryJsonRows(
    containerId,
    candidateDatabase,
    `
select
  count(*)::int as total,
  count(*) filter (where not p.prosecdef)::int as invoker,
  count(*) filter (
    where p.proconfig =
      array['search_path=pg_catalog, public, pg_temp']::text[]
  )::int as exact_search_path
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname like 'workshop_%'
`,
    'Candidate function security query',
  );
  if (rows.length !== 1) {
    throw new Error(
      `Candidate function security query returned ${rows.length} rows`,
    );
  }
  const security = functionSecuritySchema.parse(rows[0]);
  if (
    security.total !== expectedCount
    || security.invoker !== expectedCount
    || security.exact_search_path !== expectedCount
  ) {
    throw new Error(
      `Candidate function policy is ${JSON.stringify(security)}, expected ${expectedCount} invoker functions with exact search_path`,
    );
  }
  return security;
}

async function readRelationNotNullConstraintCount(
  containerId: string,
): Promise<number> {
  const rows = await queryJsonRows(
    containerId,
    candidateDatabase,
    postgres17RelationNotNullConstraintSql,
    'Candidate relation NOT NULL constraint query',
  );
  if (rows.length !== 1) {
    throw new Error(
      `Candidate NOT NULL constraint query returned ${rows.length} rows`,
    );
  }
  const count = countSchema.parse(rows[0]).count;
  if (count !== 0) {
    throw new Error(
      `PostgreSQL 17 exposed ${count} relation NOT NULL constraints, expected 0`,
    );
  }
  return count;
}

async function verifyOperatorWriteGuards(
  containerId: string,
): Promise<Readonly<{
  protectedTable: string;
  registryWritableTable: string;
  triggerCount: number;
  rejectedSqlState: '55000';
}>> {
  const protectedTable = 'workshop_security_audit_events';
  const registryWritableTable = 'workshop_registry_heads';
  await executeSql(
    containerId,
    referenceDatabase,
    [
      'create schema workshop_rebaseline',
      workshopRebaselineRejectMutationFunctionSql,
      ...workshopRebaselineWriteGuardSql(protectedTable),
    ].join(';\n'),
    'Operator Registry write-guard installation',
  );
  const guardRows = await queryJsonRows(
    containerId,
    referenceDatabase,
    `
select count(*)::int as trigger_count
from pg_catalog.pg_trigger as trigger
join pg_catalog.pg_class as relation on relation.oid = trigger.tgrelid
join pg_catalog.pg_namespace as namespace
  on namespace.oid = relation.relnamespace
where not trigger.tgisinternal
  and namespace.nspname = 'public'
  and relation.relname = '${protectedTable}'
  and trigger.tgname like 'workshop_rebaseline_%_fence'
`,
    'Operator Registry write-guard catalog query',
  );
  if (guardRows.length !== 1) {
    throw new Error('Operator Registry write-guard query returned invalid evidence');
  }
  const { trigger_count: triggerCount } = writeGuardSchema.parse(guardRows[0]);
  if (triggerCount !== 2) {
    throw new Error(
      `Operator Registry write guard installed ${triggerCount} triggers, expected 2`,
    );
  }

  await executeSql(
    containerId,
    referenceDatabase,
    `
do $workshop_rebaseline_test$
declare
  rejected boolean := false;
begin
  begin
    delete from public.${protectedTable} where false;
  exception when sqlstate '55000' then
    rejected := true;
  end;
  if not rejected then
    raise exception 'Business-table DML escaped the rebaseline guard';
  end if;

  rejected := false;
  begin
    truncate table public.${protectedTable};
  exception when sqlstate '55000' then
    rejected := true;
  end;
  if not rejected then
    raise exception 'Business-table TRUNCATE escaped the rebaseline guard';
  end if;

  delete from public.${registryWritableTable} where false;
end
$workshop_rebaseline_test$;
`,
    'Operator Registry write-guard behavior verification',
  );
  await executeSql(
    containerId,
    referenceDatabase,
    'drop schema workshop_rebaseline cascade',
    'Operator Registry write-guard cleanup',
  );
  return {
    protectedTable,
    registryWritableTable,
    triggerCount,
    rejectedSqlState: '55000',
  };
}

async function verify(
  temporaryDirectory: string,
  containerId: string,
  image: LocalPostgres17ImageEvidence,
) {
  const reference = await readWorkshopConsolidationReference();
  const localProvenance = await readLocalCatalogProvenance(reference);
  const referenceMigrationsFolder = await extractReferenceLineage(
    temporaryDirectory,
    reference,
  );
  const candidateInitialMigrationsFolder = resolve(
    temporaryDirectory,
    'candidate-initial-rebaseline',
  );
  await createInitialCandidateLineage(candidateInitialMigrationsFolder);
  const [referenceMigrations, candidateMigrations] = await Promise.all([
    loadMigrations(referenceMigrationsFolder),
    loadMigrations(candidateInitialMigrationsFolder),
  ]);
  if (referenceMigrations.length !== reference.source.journal.entryCount) {
    throw new Error(
      `Reference lineage has ${referenceMigrations.length} migrations, expected ${reference.source.journal.entryCount}`,
    );
  }
  if (candidateMigrations.length !== reference.target.migrationCount) {
    throw new Error(
      `Candidate lineage has ${candidateMigrations.length} migrations, expected ${reference.target.migrationCount}`,
    );
  }

  const serverVersion = await readPostgres17ServerVersion(containerId);
  await createDatabase(containerId, referenceDatabase);
  await createDatabase(containerId, candidateDatabase);
  const referenceJournal = await verifyMigrationJournal(
    containerId,
    referenceDatabase,
    referenceMigrations,
  );
  const candidateJournal = await verifyMigrationJournal(
    containerId,
    candidateDatabase,
    candidateMigrations,
  );

  const referenceCatalog = await readPostgres17WorkshopCatalog(
    containerId,
    referenceDatabase,
  );
  const candidateCatalog = await readPostgres17WorkshopCatalog(
    containerId,
    candidateDatabase,
  );
  const referenceManifest = createWorkshopCatalogManifest(referenceCatalog);
  const candidateManifest = createWorkshopCatalogManifest(candidateCatalog);
  const differences = compareWorkshopCatalogManifests(
    referenceManifest,
    candidateManifest,
  );
  if (
    differences.length !== reference.reviewedDifferences.count
    || sha256(JSON.stringify(differences))
      !== reference.reviewedDifferences.sha256
    || JSON.stringify(differences)
      !== JSON.stringify(reference.reviewedDifferences.entries)
  ) {
    throw new Error(
      `PostgreSQL 17 catalog has an unreviewed difference among ${differences.length} objects:\n${
        JSON.stringify(differences.slice(0, 20), null, 2)
      }`,
    );
  }
  const referenceSummary = summarizeWorkshopCatalog(referenceCatalog);
  const candidateSummary = summarizeWorkshopCatalog(candidateCatalog);
  if (
    JSON.stringify(referenceSummary)
      !== JSON.stringify(reference.source.catalogSummary)
  ) {
    throw new Error(
      'PostgreSQL 17 reference catalog does not match the pinned summary',
    );
  }
  if (
    JSON.stringify(candidateSummary)
      !== JSON.stringify(reference.target.catalogSummary)
    || sha256(JSON.stringify(referenceManifest))
      !== reference.source.catalogManifestSha256
    || sha256(JSON.stringify(candidateManifest))
      !== reference.target.catalogManifestSha256
    || JSON.stringify(candidateManifest.columns)
      !== JSON.stringify(reference.target.columns)
  ) {
    throw new Error(
      'PostgreSQL 17 consolidation target does not match its exact catalog reference',
    );
  }

  const functionSecurity = await readCandidateFunctionSecurity(
    containerId,
    reference.target.catalogSummary.functions.count,
  );
  const relationNotNullConstraintCount =
    await readRelationNotNullConstraintCount(containerId);

  await executeSql(
    containerId,
    referenceDatabase,
    `begin;
${workshopRebaselineDatabaseResetSql}
commit;
`,
    'Operator source-lineage reset rehearsal',
  );
  const resetRows = await queryJsonRows(
    containerId,
    referenceDatabase,
    `
select
  (
    select count(*)::int
    from (
      select relation.oid
      from pg_catalog.pg_class as relation
      join pg_catalog.pg_namespace as namespace
        on namespace.oid = relation.relnamespace
      where namespace.nspname = 'public'
        and relation.relname like 'workshop\\_%' escape '\\'
      union all
      select function.oid
      from pg_catalog.pg_proc as function
      join pg_catalog.pg_namespace as namespace
        on namespace.oid = function.pronamespace
      where namespace.nspname = 'public'
        and function.proname like 'workshop\\_%' escape '\\'
      union all
      select type.oid
      from pg_catalog.pg_type as type
      join pg_catalog.pg_namespace as namespace
        on namespace.oid = type.typnamespace
      where namespace.nspname = 'public'
        and type.typname like 'workshop\\_%' escape '\\'
    ) as workshop_objects
  ) as workshop_object_count,
  to_regclass('drizzle.__workshop_migrations') is not null as journal_exists
`,
    'Operator reset checkpoint query',
  );
  if (resetRows.length !== 1) {
    throw new Error('Operator reset checkpoint query returned invalid evidence');
  }
  const resetCheckpoint = resetCheckpointSchema.parse(resetRows[0]);
  if (resetCheckpoint.workshop_object_count !== 0 || resetCheckpoint.journal_exists) {
    throw new Error('Operator reset did not produce the exact empty checkpoint');
  }
  const operatorJournal = await verifyMigrationJournal(
    containerId,
    referenceDatabase,
    candidateMigrations,
  );
  const operatorCatalog = await readPostgres17WorkshopCatalog(
    containerId,
    referenceDatabase,
  );
  const operatorCatalogSha256 = sha256(JSON.stringify(
    createWorkshopCatalogManifest(operatorCatalog),
  ));
  const operatorRuntimeCatalogSha256 = sha256(JSON.stringify(
    createWorkshopCatalogManifest(
      normalizeWorkshopCatalogRuntimeOwnership(operatorCatalog),
    ),
  ));
  if (
    operatorCatalogSha256 !== reference.target.catalogManifestSha256
    || operatorCatalogSha256 !== workshopDatabaseCatalogManifestSha256
    || operatorRuntimeCatalogSha256
      !== workshopDatabaseRuntimeCatalogManifestSha256
  ) {
    throw new Error('Operator reset and reapply did not reach the target catalog');
  }
  const operatorWriteGuards = await verifyOperatorWriteGuards(containerId);

  return {
    image,
    serverVersion,
    localProvenance,
    source: reference.source,
    migrationJournals: {
      reference: referenceJournal,
      candidate: candidateJournal,
      referenceStatementCount: referenceMigrations.reduce(
        (count, migration) => count + migration.statements.length,
        0,
      ),
      candidateStatementCount: candidateMigrations.reduce(
        (count, migration) => count + migration.statements.length,
        0,
      ),
    },
    catalog: {
      consolidationContract: reference.generator.contract,
      referenceSummary,
      candidateSummary,
      referenceManifestSha256: sha256(JSON.stringify(referenceManifest)),
      candidateManifestSha256: sha256(JSON.stringify(candidateManifest)),
      differenceCount: differences.length,
      reviewedDifferenceManifestSha256: reference.reviewedDifferences.sha256,
      targetColumnManifestCount: reference.target.columns.length,
      retainedTriggerManifestCount: reference.target.retainedTriggers.length,
    },
    candidateSecurity: {
      functions: functionSecurity,
      exactSearchPath: workshopFunctionSearchPathConfiguration,
      relationNotNullConstraintCount,
    },
    operatorRebaseline: {
      resetCheckpoint,
      migrationJournal: operatorJournal,
      targetCatalogManifestSha256: operatorCatalogSha256,
      targetRuntimeCatalogManifestSha256: operatorRuntimeCatalogSha256,
      writeGuards: operatorWriteGuards,
    },
    equivalentToReviewedConsolidationTarget: true,
  } as const;
}

async function main(): Promise<void> {
  if (process.argv.length !== 2) {
    throw new Error('Usage: pnpm db:verify-rebaseline:pg17');
  }
  const temporaryDirectory = await mkdtemp(
    join(tmpdir(), 'daoyuan-workshop-postgres17-'),
  );
  const containerName =
    `daoyuan-workshop-pg17-${process.pid}-${randomUUID().slice(0, 12)}`;
  let containerId: string | undefined;
  let evidence: Awaited<ReturnType<typeof verify>> | undefined;
  let failure: unknown;

  try {
    const container = await startLocalPostgres17(containerName);
    containerId = container.containerId;
    evidence = await verify(
      temporaryDirectory,
      containerId,
      container.image,
    );
  } catch (error) {
    failure = error;
  } finally {
    const cleanupFailures: unknown[] = [];
    if (containerId !== undefined) {
      try {
        await stopLocalPostgres17(containerId);
      } catch (error) {
        cleanupFailures.push(error);
      }
    }
    try {
      await rm(temporaryDirectory, { recursive: true, force: true });
    } catch (error) {
      cleanupFailures.push(error);
    }
    if (cleanupFailures.length > 0) {
      failure = failure === undefined
        ? new AggregateError(cleanupFailures, 'Verifier cleanup failed')
        : new AggregateError(
          [failure, ...cleanupFailures],
          'Verification and cleanup failed',
        );
    }
  }

  if (failure !== undefined) {
    if (failure instanceof Error) {
      throw failure;
    }
    throw new Error(
      'PostgreSQL 17 verification failed with a non-Error value',
      { cause: failure },
    );
  }
  if (evidence === undefined) {
    throw new Error('PostgreSQL 17 verification produced no evidence');
  }
  process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(
    `Workshop PostgreSQL 17 verification failed: ${message}\n`,
  );
  process.exitCode = 1;
});
