import { createHash, randomUUID } from 'node:crypto';
import {
  mkdtemp,
  rm,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import {
  compareWorkshopCatalogManifests,
  createWorkshopCatalogManifest,
  summarizeWorkshopCatalog,
  type WorkshopCatalog,
  workshopCatalogQueries,
} from '../testing/database-catalog';
import {
  freezeWorkshopMigrationLineage,
  verifyPGliteCurrentLineage,
  verifyWorkshopCatalogPolicy,
} from './current-lineage-verifier';
import { verifyDraftStoragePostgres17 } from './draft-storage-postgres17';
import {
  createPostgres17Database as createDatabase,
  createPostgres17SqlPort,
  executePostgres17Sql as executeSql,
  type LocalPostgres17ImageEvidence,
  queryPostgres17JsonRows as queryJsonRows,
  startLocalPostgres17,
  stopLocalPostgres17,
  workshopPostgres17ServerVersionNumber,
} from './local-postgres17';
import type { WorkshopMigrationPlan } from './migration-contract';
import { verifyPostgres17ConcurrentInvariants } from './postgres17-concurrency-suite';
import { workshopMigrationTimeouts } from './safe-migration-runner';

const currentDatabase = 'workshop_current';
const replicaDatabase = 'workshop_current_replica';
const migrationSchema = 'drizzle';
const migrationTable = '__workshop_migrations';

const serverVersionSchema = z.object({
  current_schema: z.literal('public'),
  search_path: z.string().min(1),
  server_version: z.string(),
  server_version_num: z.number().int(),
}).strict();
const migrationJournalRowSchema = z.object({
  id: z.string().regex(/^[1-9][0-9]*$/u),
  hash: z.string().regex(/^[0-9a-f]{64}$/u),
  createdAt: z.string().regex(/^[1-9][0-9]*$/u),
  transactionId: z.string().regex(/^[1-9][0-9]*$/u),
}).strict();
const countSchema = z.object({
  count: z.number().int().nonnegative(),
}).strict();

type JournalEvidence = Readonly<{
  firstApplyCount: number;
  firstApplyTransactionCount: number;
  secondApplyCount: number;
  recordedEntriesSha256: string;
}>;

function sha256(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}

function sqlLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

async function readRecordedJournal(
  containerId: string,
  database: string,
): Promise<readonly z.infer<typeof migrationJournalRowSchema>[]> {
  const rows = await queryJsonRows(
    containerId,
    database,
    `
select
  id::text as id,
  hash,
  created_at::text as "createdAt",
  xmin::text as "transactionId"
from ${migrationSchema}.${migrationTable} as migration_journal
order by migration_journal.id
`,
    `${database} migration journal query`,
  );
  return rows.map((row) => migrationJournalRowSchema.parse(row));
}

function verifyRecordedJournal(
  plan: WorkshopMigrationPlan,
  rows: readonly z.infer<typeof migrationJournalRowSchema>[],
): void {
  const expected = plan.map((migration, index) => ({
    id: String(index + 1),
    hash: migration.hash,
    createdAt: String(migration.folderMillis),
  }));
  const actual = rows.map(({ id, hash, createdAt }) => ({
    id,
    hash,
    createdAt,
  }));
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    const mismatchIndex = actual.findIndex((row, index) =>
      JSON.stringify(row) !== JSON.stringify(expected[index]));
    throw new Error(
      'PostgreSQL 17 migration journal is not an exact plan match at '
      + `${mismatchIndex}: expected ${JSON.stringify(expected[mismatchIndex])}, `
      + `received ${JSON.stringify(actual[mismatchIndex])}`,
    );
  }
  if (new Set(rows.map(({ transactionId }) => transactionId)).size !== rows.length) {
    throw new Error(
      'PostgreSQL 17 did not record each Workshop migration in a distinct transaction',
    );
  }
}

async function applyPendingMigrations(
  containerId: string,
  database: string,
  plan: WorkshopMigrationPlan,
): Promise<Readonly<{
  appliedCount: number;
  transactionCount: number;
}>> {
  const journalExistsRows = await queryJsonRows(
    containerId,
    database,
    `
select to_regclass('${migrationSchema}.${migrationTable}') is not null as exists
`,
    `${database} migration journal existence query`,
  );
  const journalExists = z.object({ exists: z.boolean() }).strict()
    .parse(journalExistsRows[0]).exists;
  const recorded = journalExists
    ? await readRecordedJournal(containerId, database)
    : [];
  verifyRecordedJournal(plan.slice(0, recorded.length), recorded);
  const pending = plan.slice(recorded.length);

  for (const migration of pending) {
    const timeout = workshopMigrationTimeouts[migration.phase];
    const statements = [
      'begin;',
      'set local search_path to public, pg_catalog, pg_temp;',
      "set local lock_timeout = '5s';",
      `set local statement_timeout = ${sqlLiteral(timeout.statement)};`,
      "set local idle_in_transaction_session_timeout = '30s';",
      `set local transaction_timeout = ${sqlLiteral(timeout.transaction)};`,
      `create schema if not exists ${migrationSchema};`,
      `create table if not exists ${migrationSchema}.${migrationTable} (
  id serial primary key,
  hash text not null check (hash ~ '^[0-9a-f]{64}$'),
  created_at bigint not null unique
);`,
      ...migration.statements,
      `insert into ${migrationSchema}.${migrationTable} (hash, created_at)
values (${sqlLiteral(migration.hash)}, ${migration.folderMillis});`,
      'commit;',
    ];
    await executeSql(
      containerId,
      database,
      statements.join('\n'),
      `${database} migration ${migration.tag}`,
    );
  }

  return {
    appliedCount: pending.length,
    transactionCount: pending.length,
  };
}

async function verifyMigrationApplication(
  containerId: string,
  database: string,
  plan: WorkshopMigrationPlan,
): Promise<JournalEvidence> {
  const firstApply = await applyPendingMigrations(
    containerId,
    database,
    plan,
  );
  if (firstApply.appliedCount !== plan.length) {
    throw new Error(
      `${database} first apply ran ${firstApply.appliedCount} migrations, expected ${plan.length}`,
    );
  }
  const firstJournal = await readRecordedJournal(containerId, database);
  verifyRecordedJournal(plan, firstJournal);

  const secondApply = await applyPendingMigrations(
    containerId,
    database,
    plan,
  );
  if (secondApply.appliedCount !== 0) {
    throw new Error(
      `${database} second apply unexpectedly ran ${secondApply.appliedCount} migrations`,
    );
  }
  const secondJournal = await readRecordedJournal(containerId, database);
  verifyRecordedJournal(plan, secondJournal);

  return {
    firstApplyCount: firstApply.appliedCount,
    firstApplyTransactionCount: firstApply.transactionCount,
    secondApplyCount: secondApply.appliedCount,
    recordedEntriesSha256: sha256(
      firstJournal.map(({ id, hash, createdAt }) =>
        JSON.stringify({ id, hash, createdAt })).join('\n'),
    ),
  };
}

async function readWorkshopCatalogFromPostgres(
  containerId: string,
  database: string,
): Promise<WorkshopCatalog> {
  const readCategory = async (
    category: keyof typeof workshopCatalogQueries,
  ): Promise<readonly string[]> => {
    const rows = await queryJsonRows(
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

async function readServerVersion(
  containerId: string,
): Promise<z.infer<typeof serverVersionSchema>> {
  const rows = await queryJsonRows(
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
  const version = serverVersionSchema.parse(rows[0]);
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

async function readSingleCount(
  containerId: string,
  sql: string,
  label: string,
): Promise<number> {
  const rows = await queryJsonRows(
    containerId,
    currentDatabase,
    sql,
    label,
  );
  return countSchema.parse(rows[0]).count;
}

async function verify(
  temporaryDirectory: string,
  containerId: string,
  image: LocalPostgres17ImageEvidence,
) {
  const lineageDirectory = join(temporaryDirectory, 'current-lineage');
  const lineage = await freezeWorkshopMigrationLineage(lineageDirectory);
  const pglite = await verifyPGliteCurrentLineage(lineage);
  const serverVersion = await readServerVersion(containerId);

  await createDatabase(containerId, currentDatabase);
  await createDatabase(containerId, replicaDatabase);
  const [currentJournal, replicaJournal] = await Promise.all([
    verifyMigrationApplication(containerId, currentDatabase, lineage.plan),
    verifyMigrationApplication(containerId, replicaDatabase, lineage.plan),
  ]);
  const [currentCatalog, replicaCatalog] = await Promise.all([
    readWorkshopCatalogFromPostgres(containerId, currentDatabase),
    readWorkshopCatalogFromPostgres(containerId, replicaDatabase),
  ]);
  const currentManifest = createWorkshopCatalogManifest(currentCatalog);
  const replicaManifest = createWorkshopCatalogManifest(replicaCatalog);
  const pgliteManifest = createWorkshopCatalogManifest(pglite.catalog);
  const replicaDifferences = compareWorkshopCatalogManifests(
    currentManifest,
    replicaManifest,
  );
  if (replicaDifferences.length > 0) {
    throw new Error(
      `PostgreSQL 17 repeated fresh apply has ${replicaDifferences.length} catalog differences`,
    );
  }
  const pgliteDifferences = compareWorkshopCatalogManifests(
    pgliteManifest,
    currentManifest,
  );
  if (pgliteDifferences.length > 0) {
    throw new Error(
      `PostgreSQL 17 and PGlite current lineage have ${pgliteDifferences.length} catalog differences:\n${
        JSON.stringify(pgliteDifferences.slice(0, 20), null, 2)
      }`,
    );
  }
  const catalogPolicy = verifyWorkshopCatalogPolicy(currentCatalog);
  const relationNotNullConstraintCount = await readSingleCount(
    containerId,
    `
select count(*)::int as count
from pg_constraint constraint_row
join pg_class relation on relation.oid = constraint_row.conrelid
join pg_namespace namespace on namespace.oid = relation.relnamespace
where namespace.nspname = 'public'
  and relation.relname like 'workshop_%'
  and constraint_row.contype = 'n'
`,
    'PostgreSQL 17 relation NOT NULL constraint query',
  );
  if (relationNotNullConstraintCount !== 0) {
    throw new Error(
      `PostgreSQL 17 exposed ${relationNotNullConstraintCount} relation NOT NULL constraints`,
    );
  }

  const sqlPort = createPostgres17SqlPort(containerId);
  const draftStorage = await verifyDraftStoragePostgres17(
    sqlPort,
    currentDatabase,
  );
  const concurrency = await verifyPostgres17ConcurrentInvariants(
    sqlPort,
    currentDatabase,
  );
  const currentSummary = summarizeWorkshopCatalog(currentCatalog);
  return {
    image,
    serverVersion,
    lineage: {
      migrationCount: lineage.plan.length,
      tags: lineage.plan.map(({ tag, phase }) => ({ tag, phase })),
      journalSha256: lineage.journalSha256,
    },
    migrationJournals: {
      current: currentJournal,
      replica: replicaJournal,
    },
    catalog: {
      currentSummary,
      currentManifestSha256: sha256(JSON.stringify(currentManifest)),
      replicaManifestSha256: sha256(JSON.stringify(replicaManifest)),
      pgliteManifestSha256: sha256(JSON.stringify(pgliteManifest)),
      replicaDifferenceCount: replicaDifferences.length,
      pgliteDifferenceCount: pgliteDifferences.length,
      policy: catalogPolicy,
      relationNotNullConstraintCount,
    },
    pglite: pglite.evidence,
    draftStorage,
    concurrency,
    equivalent: true,
  } as const;
}

async function main(): Promise<void> {
  const temporaryDirectory = await mkdtemp(
    join(tmpdir(), 'daoyuan-workshop-current-pg17-'),
  );
  const containerName =
    `daoyuan-workshop-current-pg17-${process.pid}-${randomUUID().slice(0, 12)}`;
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
        const message = error instanceof Error ? error.message : String(error);
        if (!message.includes('No such container')) cleanupFailures.push(error);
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
    if (failure instanceof Error) throw failure;
    throw new Error(
      'PostgreSQL 17 current-lineage verification failed with a non-Error value',
      { cause: failure },
    );
  }
  if (evidence === undefined) {
    throw new Error('PostgreSQL 17 current-lineage verification produced no evidence');
  }
  process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(
    `Workshop PostgreSQL 17 current-lineage verification failed: ${message}\n`,
  );
  process.exitCode = 1;
});
