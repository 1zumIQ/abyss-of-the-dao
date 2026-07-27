import { spawn } from 'node:child_process';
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
  compareWorkshopCatalogManifests,
  createWorkshopCatalogManifest,
  normalizeWorkshopCatalogForPrelaunchParity,
  summarizeWorkshopCatalog,
  type WorkshopCatalog,
  workshopCatalogQueries,
  workshopFunctionSearchPathConfiguration,
} from '../testing/database-catalog';
import {
  workshopPrelaunchCatalogReference,
} from '../testing/database-catalog-reference';

const postgresImage =
  'postgres@sha256:a426e44bac0b759c95894d68e1a0ac03ecc20b619f498a91aae373bf06d8508d';
const expectedServerVersionNumber = 170_010;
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
const jsonRowSchema = z.record(z.string(), z.unknown());
const serverVersionSchema = z.object({
  current_schema: z.literal('public'),
  search_path: z.string().min(1),
  server_version: z.string(),
  server_version_num: z.number().int(),
});
const containerPlatformSchema = z.string().regex(
  /^[a-z0-9_-]+\/[a-z0-9_-]+$/u,
);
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
type ProcessResult = Readonly<{
  stdout: string;
  stderr: string;
}>;
type RunProcessOptions = Readonly<{
  cwd?: string;
  input?: string;
  label: string;
}>;
type JournalEvidence = Readonly<{
  firstApplyCount: number;
  firstApplyTransactionCount: number;
  secondApplyCount: number;
  recordedEntries: readonly z.infer<typeof migrationJournalRowSchema>[];
  recordedEntriesSha256: string;
}>;
type PostgresReadinessEvidence = Readonly<{
  attemptCount: number;
  pidOneCommand: 'postgres';
  sqlProbe: 1;
}>;

function sha256(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}

async function verifyLocalCatalogProvenance(): Promise<Readonly<{
  catalogReaderSha256: string;
  lockfileSha256: string;
}>> {
  const reference = workshopPrelaunchCatalogReference;
  const catalogReaderSha256 = sha256(await readFile(resolve(
    repositoryRoot,
    reference.generator.sourcePath,
  )));
  if (catalogReaderSha256 !== reference.generator.sourceSha256) {
    throw new Error('Catalog reader changed without refreshing its provenance');
  }
  const lockfileSha256 = sha256(await readFile(resolve(
    repositoryRoot,
    reference.runtime.lockfilePath,
  )));
  if (lockfileSha256 !== reference.runtime.lockfileSha256) {
    throw new Error('Dependency lockfile changed without refreshing catalog provenance');
  }
  return { catalogReaderSha256, lockfileSha256 };
}

function formatProcessFailure(
  label: string,
  code: number | null,
  signal: NodeJS.Signals | null,
  stdout: string,
  stderr: string,
): Error {
  const detail = [stderr.trim(), stdout.trim()]
    .filter((value) => value.length > 0)
    .join('\n')
    .slice(-8_000);
  const status = signal === null ? `exit ${code ?? 'unknown'}` : signal;
  return new Error(
    `${label} failed with ${status}${detail.length > 0 ? `:\n${detail}` : ''}`,
  );
}

function runProcess(
  command: string,
  args: readonly string[],
  options: RunProcessOptions,
): Promise<ProcessResult> {
  return new Promise((resolveProcess, rejectProcess) => {
    const child = spawn(command, [...args], {
      cwd: options.cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;

    const rejectOnce = (error: Error) => {
      if (settled) return;
      settled = true;
      rejectProcess(error);
    };

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.once('error', rejectOnce);
    child.stdin.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EPIPE') {
        rejectOnce(error);
      }
    });
    child.once('close', (code, signal) => {
      if (settled) return;
      settled = true;
      if (code === 0) {
        resolveProcess({ stdout, stderr });
        return;
      }
      rejectProcess(formatProcessFailure(
        options.label,
        code,
        signal,
        stdout,
        stderr,
      ));
    });
    child.stdin.end(options.input);
  });
}

async function docker(
  args: readonly string[],
  label: string,
  input?: string,
): Promise<ProcessResult> {
  return runProcess('docker', args, {
    ...(input === undefined ? {} : { input }),
    label,
  });
}

async function waitForPostgres(
  containerId: string,
): Promise<PostgresReadinessEvidence> {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const pidOne = await docker(
        ['exec', containerId, 'cat', '/proc/1/comm'],
        'PostgreSQL PID 1 readiness check',
      );
      if (pidOne.stdout.trim() !== 'postgres') {
        throw new Error('PostgreSQL PID 1 has not execed the final server');
      }
      await docker(
        [
          'exec',
          containerId,
          'pg_isready',
          '--username=postgres',
          '--dbname=postgres',
          '--quiet',
        ],
        'PostgreSQL readiness check',
      );
      const sqlProbe = await docker(
        psqlArgs(containerId, 'postgres'),
        'PostgreSQL SQL readiness check',
        'select 1;\n',
      );
      if (sqlProbe.stdout.trim() !== '1') {
        throw new Error('PostgreSQL SQL readiness probe returned an invalid value');
      }
      return {
        attemptCount: attempt + 1,
        pidOneCommand: 'postgres',
        sqlProbe: 1,
      };
    } catch {
      await new Promise<void>((resolveDelay) => {
        setTimeout(resolveDelay, 250);
      });
    }
  }

  let logs = '';
  try {
    logs = (await docker(
      ['logs', containerId],
      'PostgreSQL container logs',
    )).stdout;
  } catch {
    // The readiness failure below remains the actionable error.
  }
  throw new Error(
    `PostgreSQL 17 did not become ready${
      logs.trim().length > 0 ? `:\n${logs.trim().slice(-8_000)}` : ''
    }`,
  );
}

function psqlArgs(containerId: string, database: string): readonly string[] {
  return [
    'exec',
    '--interactive',
    containerId,
    'psql',
    '--username=postgres',
    `--dbname=${database}`,
    '--no-psqlrc',
    '--quiet',
    '--no-align',
    '--tuples-only',
    '--set=ON_ERROR_STOP=1',
  ];
}

async function executeSql(
  containerId: string,
  database: string,
  sql: string,
  label: string,
): Promise<void> {
  await docker(psqlArgs(containerId, database), label, sql);
}

async function queryJsonRows(
  containerId: string,
  database: string,
  query: string,
  label: string,
): Promise<readonly Record<string, unknown>[]> {
  const normalizedQuery = query.trim().replace(/;+\s*$/u, '');
  const result = await docker(
    psqlArgs(containerId, database),
    label,
    `select row_to_json(workshop_query_row)::text
from (
${normalizedQuery}
) as workshop_query_row;
`,
  );

  return result.stdout
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => jsonRowSchema.parse(JSON.parse(line) as unknown));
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
    const transaction = [
      'begin;',
      'set local search_path to public, pg_catalog, pg_temp;',
      "set local lock_timeout = '5s';",
      "set local statement_timeout = '5min';",
      "set local idle_in_transaction_session_timeout = '30s';",
      "set local transaction_timeout = '15min';",
      ...migration.statements,
      `
insert into ${migrationSchema}.${migrationTable} (hash, created_at)
values ('${migration.hash}', ${migration.entry.when});
`,
      'commit;',
    ];
    await executeSql(
      containerId,
      database,
      transaction.join('\n'),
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
  const expectedEntries = migrations.map(({ entry, hash }) => ({
    hash,
    created_at: String(entry.when),
  }));
  if (JSON.stringify(recordedEntries) !== JSON.stringify(expectedEntries)) {
    throw new Error(`${database} Drizzle journal differs from its lineage`);
  }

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
  if (rows.length !== 1) {
    throw new Error(`PostgreSQL version query returned ${rows.length} rows`);
  }
  const version = serverVersionSchema.parse(rows[0]);
  if (version.server_version_num !== expectedServerVersionNumber) {
    throw new Error(
      `PostgreSQL server_version_num is ${version.server_version_num}, expected ${
        expectedServerVersionNumber
      }`,
    );
  }
  return version;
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
    `
select count(*)::int as count
from pg_constraint con
join pg_class c on c.oid = con.conrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname like 'workshop_%'
  and con.contype = 'n'
`,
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

async function createDatabase(
  containerId: string,
  database: string,
): Promise<void> {
  await docker(
    [
      'exec',
      containerId,
      'createdb',
      '--username=postgres',
      database,
    ],
    `${database} creation`,
  );
}

async function verify(
  temporaryDirectory: string,
  containerId: string,
  containerImageId: string,
  containerPlatform: string,
  readiness: PostgresReadinessEvidence,
) {
  const localProvenance = await verifyLocalCatalogProvenance();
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

  const serverVersion = await readServerVersion(containerId);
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

  const rawReferenceCatalog = await readWorkshopCatalogFromPostgres(
    containerId,
    referenceDatabase,
  );
  const rawCandidateCatalog = await readWorkshopCatalogFromPostgres(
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
    image: {
      reference: postgresImage,
      containerImageId,
      containerPlatform,
      pullPolicy: 'never',
      networkMode: 'none',
      publishedHostPorts: 0,
      readiness,
    },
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
  const temporaryDirectory = await mkdtemp(
    join(tmpdir(), 'daoyuan-workshop-postgres17-'),
  );
  const containerName =
    `daoyuan-workshop-pg17-${process.pid}-${randomUUID().slice(0, 12)}`;
  const databasePassword = randomUUID().replaceAll('-', '');
  let containerId: string | undefined;
  let evidence: Awaited<ReturnType<typeof verify>> | undefined;
  let failure: unknown;

  try {
    const started = await docker(
      [
        'run',
        '--detach',
        '--rm',
        '--pull=never',
        `--name=${containerName}`,
        '--network=none',
        '--env',
        `POSTGRES_PASSWORD=${databasePassword}`,
        postgresImage,
      ],
      'PostgreSQL 17 container start',
    );
    containerId = started.stdout.trim();
    if (!/^[0-9a-f]{64}$/u.test(containerId)) {
      throw new Error('Docker returned an invalid PostgreSQL container ID');
    }
    const readiness = await waitForPostgres(containerId);
    const imageInspection = await docker(
      ['inspect', '--format={{.Image}}', containerId],
      'PostgreSQL container image inspection',
    );
    const containerImageId = imageInspection.stdout.trim();
    if (!/^sha256:[0-9a-f]{64}$/u.test(containerImageId)) {
      throw new Error('Docker returned an invalid PostgreSQL image ID');
    }
    const platformInspection = await docker(
      [
        'image',
        'inspect',
        '--format={{.Os}}/{{.Architecture}}',
        containerImageId,
      ],
      'PostgreSQL image platform inspection',
    );
    const containerPlatform = containerPlatformSchema.parse(
      platformInspection.stdout.trim(),
    );
    evidence = await verify(
      temporaryDirectory,
      containerId,
      containerImageId,
      containerPlatform,
      readiness,
    );
  } catch (error) {
    failure = error;
  } finally {
    const cleanupFailures: unknown[] = [];
    if (containerId !== undefined) {
      try {
        await docker(
          ['rm', '--force', containerId],
          'PostgreSQL 17 container cleanup',
        );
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
