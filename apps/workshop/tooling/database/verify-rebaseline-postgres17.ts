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

import { parseCliOptions } from '@daoyuan/cli/parse';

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
  normalizeWorkshopCatalogForPrelaunchParity,
  summarizeWorkshopCatalog,
  workshopFunctionSearchPathConfiguration,
} from '../testing/database-catalog';
import {
  assertCatalogReaderProvenance,
  assertCatalogRuntimeProvenance,
  readCatalogRuntimeProvenance,
  refreshCatalogRuntimeReference,
  type CatalogRuntimeProvenance,
  type CatalogRuntimeReference,
} from '../testing/catalog-runtime-provenance';
import {
  workshopPrelaunchCatalogReference,
} from '../testing/database-catalog-reference';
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
  refresh: boolean,
): Promise<Readonly<{
  catalogReaderSha256: string;
  runtime: CatalogRuntimeProvenance;
}>> {
  const reference = workshopPrelaunchCatalogReference;
  const catalogReaderSha256 = await assertCatalogReaderProvenance(
    resolve(repositoryRoot, reference.generator.sourcePath),
    reference.generator.sourceSha256,
  );
  const runtime = await readCatalogRuntimeProvenance();
  if (!refresh) {
    assertCatalogRuntimeProvenance(runtime, reference.runtime);
  }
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
): Promise<string> {
  const reference = workshopPrelaunchCatalogReference;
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
    security.total !== 77
    || security.invoker !== 77
    || security.exact_search_path !== 77
  ) {
    throw new Error(
      `Candidate function policy is ${JSON.stringify(security)}, expected 77 invoker functions with exact search_path`,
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

async function verify(
  temporaryDirectory: string,
  containerId: string,
  image: LocalPostgres17ImageEvidence,
  refresh: boolean,
) {
  const localProvenance = await readLocalCatalogProvenance(refresh);
  const referenceMigrationsFolder = await extractReferenceLineage(
    temporaryDirectory,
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
  if (referenceMigrations.length !== 25) {
    throw new Error(
      `Reference lineage has ${referenceMigrations.length} migrations, expected 25`,
    );
  }
  if (candidateMigrations.length !== 2) {
    throw new Error(
      `Candidate lineage has ${candidateMigrations.length} migrations, expected 2`,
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

  const rawReferenceCatalog = await readPostgres17WorkshopCatalog(
    containerId,
    referenceDatabase,
  );
  const rawCandidateCatalog = await readPostgres17WorkshopCatalog(
    containerId,
    candidateDatabase,
  );
  const referenceCatalog = normalizeWorkshopCatalogForPrelaunchParity(
    rawReferenceCatalog,
  );
  const candidateCatalog = normalizeWorkshopCatalogForPrelaunchParity(
    rawCandidateCatalog,
  );
  const referenceManifest = createWorkshopCatalogManifest(referenceCatalog);
  const candidateManifest = createWorkshopCatalogManifest(candidateCatalog);
  const differences = compareWorkshopCatalogManifests(
    referenceManifest,
    candidateManifest,
  );
  if (differences.length > 0) {
    throw new Error(
      `PostgreSQL 17 catalog has ${differences.length} object differences:\n${
        JSON.stringify(differences.slice(0, 20), null, 2)
      }`,
    );
  }
  const referenceSummary = summarizeWorkshopCatalog(referenceCatalog);
  const candidateSummary = summarizeWorkshopCatalog(candidateCatalog);
  if (
    JSON.stringify(referenceSummary)
      !== JSON.stringify(workshopPrelaunchCatalogReference.summary)
  ) {
    throw new Error(
      'PostgreSQL 17 reference catalog does not match the pinned summary',
    );
  }

  const functionSecurity = await readCandidateFunctionSecurity(containerId);
  const relationNotNullConstraintCount =
    await readRelationNotNullConstraintCount(containerId);

  return {
    image,
    serverVersion,
    localProvenance,
    source: workshopPrelaunchCatalogReference.source,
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
      normalizationContract:
        workshopPrelaunchCatalogReference.generator.contract,
      referenceSummary,
      candidateSummary,
      referenceManifestSha256: sha256(JSON.stringify(referenceManifest)),
      candidateManifestSha256: sha256(JSON.stringify(candidateManifest)),
      differenceCount: differences.length,
    },
    candidateSecurity: {
      functions: functionSecurity,
      exactSearchPath: workshopFunctionSearchPathConfiguration,
      relationNotNullConstraintCount,
    },
    equivalent: true,
  } as const;
}

async function main(): Promise<void> {
  const options = parseCliOptions({
    name: 'db:verify-rebaseline:pg17',
    args: process.argv.slice(2),
    options: ['--refresh'],
    unknownError: 'Usage: pnpm db:verify-rebaseline:pg17 [--refresh]',
  });
  const refresh = options.refresh === true;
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
      refresh,
    );
    if (refresh) {
      const reference = workshopPrelaunchCatalogReference;
      const newRuntime: CatalogRuntimeReference = {
        ...evidence.localProvenance.runtime,
        embeddedPostgres: reference.runtime.embeddedPostgres,
      };
      await refreshCatalogRuntimeReference(
        resolve(
          scriptDirectory,
          '../testing/database-catalog-reference.ts',
        ),
        reference,
        newRuntime,
      );
    }
  } catch (error) {
    failure = error;
  } finally {
    const cleanupFailures: unknown[] = [];
    if (containerId !== undefined) {
      try {
        await stopLocalPostgres17(containerId);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!message.includes('No such container')) {
          cleanupFailures.push(error);
        }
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
