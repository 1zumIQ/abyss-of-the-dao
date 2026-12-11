import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PGlite } from '@electric-sql/pglite';
import { afterAll } from 'vitest';

import {
  createWorkshopPGliteTestDatabase as createDatabase,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/tooling/workshop/local-pglite';
import { workshopMigrationsFolder } from '@daoyuan/database/tooling/workshop/migration-contract';

import { readOrProduceSnapshot } from './snapshot-cache';

let migratedData: Promise<Blob> | undefined;

function snapshotPath(): string {
  const manifest = join(dirname(fileURLToPath(import.meta.resolve('@electric-sql/pglite'))), '../package.json');
  const { version } = JSON.parse(readFileSync(manifest, 'utf8')) as { version: string };
  const hash = createHash('sha256').update(JSON.stringify([version, process.version, process.platform, process.arch]));
  const sqlFiles = readdirSync(workshopMigrationsFolder).filter((name) => name.endsWith('.sql')).sort();
  for (const name of ['meta/_journal.json', ...sqlFiles]) {
    hash.update(name).update('\0').update(readFileSync(join(workshopMigrationsFolder, name))).update('\0');
  }
  return join(tmpdir(), 'daoyuan-pglite-cache', hash.digest('hex') + '.tar');
}

async function loadMigratedData(): Promise<Blob> {
  // Workers starting on a cold cache wait for one migration instead of each
  // running their own.
  const tar = await readOrProduceSnapshot(snapshotPath(), async () => {
    const database = await createDatabase();
    try {
      return new Uint8Array(await (await database.database.dumpDataDir('none')).arrayBuffer());
    } finally {
      await database.close();
    }
  });
  return new Blob([tar]);
}

type WorkshopPGliteTestDatabaseOptions = Readonly<{
  /**
   * Enables prepared transactions, whose row locks outlive this single
   * connection's session, so a test can hold a lock as another transaction would.
   */
  preparedTransactions?: boolean;
}>;

export async function createWorkshopPGliteTestDatabase(
  options: WorkshopPGliteTestDatabaseOptions = {},
) {
  migratedData ??= loadMigratedData().catch((error: unknown) => {
    migratedData = undefined;
    throw error;
  });
  return createDatabase({
    loadDataDir: await migratedData,
    ...(options.preparedTransactions
      ? { startParams: [...PGlite.defaultStartParams, '-c', 'max_prepared_transactions=4'] }
      : {}),
  });
}

const userRelations = `
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast')
    and n.nspname !~ '^pg_(toast_)?temp_'
`;

/** The catalogs DDL writes besides `pg_class`. */
const definitionCatalogs = [
  'pg_namespace', 'pg_attribute', 'pg_attrdef', 'pg_constraint', 'pg_index', 'pg_trigger', 'pg_proc',
  'pg_type', 'pg_enum', 'pg_rewrite', 'pg_policy', 'pg_sequence', 'pg_extension', 'pg_authid',
  'pg_db_role_setting', 'pg_largeobject_metadata', 'pg_description',
];

/**
 * Changes whenever DDL ran. Transaction IDs only grow, so an inserted or
 * updated catalog row raises its catalog's newest `xmin`, and a deleted one
 * lowers its row count. `pg_class` contributes a digest of its definition
 * columns instead, because a reset's TRUNCATE rewrites its storage columns.
 * Temporary namespaces are left out: `DISCARD ALL` empties them but keeps
 * their rows.
 */
const catalogFingerprint = `
  select concat_ws(' ',
    (select md5(string_agg(concat_ws(' ', c.oid, n.nspname, c.relname, c.relkind, c.relnatts,
      c.relpersistence, c.relrowsecurity, c.relforcerowsecurity, c.relreplident, c.reloptions::text,
      c.relacl::text), e'\\n' order by c.oid)) from pg_class c ${userRelations}),
    ${definitionCatalogs.map((catalog) => `(
      select count(*) || ':' || coalesce(max(xmin::text::bigint), 0) from ${catalog}
      ${catalog === 'pg_namespace' ? "where nspname !~ '^pg_(toast_)?temp_'" : ''}
    )`).join(',\n    ')}
  )
`;

type SnapshotBaseline = Readonly<{
  fingerprint: string;
  /** Every table outside the system schemas, schema-qualified and quoted. */
  tables: readonly string[];
  /** The `COPY` text of each table the snapshot holds rows in. */
  rows: ReadonlyMap<string, Blob>;
  /** One statement setting every sequence to its snapshot value, or `undefined`. */
  sequences: string | undefined;
}>;

async function readSessionCheck(database: PGlite) {
  const { rows: [check] } = await database.query<{ fingerprint: string; prepared: number }>(`
    select (${catalogFingerprint}) as fingerprint,
      (select count(*)::int from pg_prepared_xacts) as prepared
  `);
  return check!;
}

async function captureBaseline(database: PGlite): Promise<SnapshotBaseline> {
  const { fingerprint } = await readSessionCheck(database);
  const { rows: tables } = await database.query<{ name: string }>(`
    select format('%I.%I', n.nspname, c.relname) as name
    from pg_class c ${userRelations} and c.relkind = 'r'
    order by 1
  `);
  const rows = new Map<string, Blob>();
  for (const { name } of tables) {
    const { blob } = await database.query(`copy ${name} to '/dev/blob'`);
    if (blob && blob.size > 0) rows.set(name, blob);
  }
  const { rows: sequences } = await database.query<{ restore: string }>(`
    select format('setval(%L, %s, %s)', format('%I.%I', schemaname, sequencename),
      coalesce(last_value, start_value), (last_value is not null)::text) as restore
    from pg_sequences order by schemaname, sequencename
  `);
  return Object.freeze({
    fingerprint,
    tables: tables.map(({ name }) => name),
    rows,
    sequences: sequences.length > 0
      ? `select ${sequences.map(({ restore }) => restore).join(', ')}`
      : undefined,
  });
}

/**
 * Returns the engine to the snapshot state, or `false` when only a new engine
 * can: the case closed it, changed the schema or left a prepared transaction.
 */
async function restoreBaseline(database: PGlite, baseline: SnapshotBaseline): Promise<boolean> {
  if (database.closed) return false;
  if (database.isInTransaction()) await database.exec('rollback');
  await database.exec('discard all');
  const check = await readSessionCheck(database);
  if (check.fingerprint !== baseline.fingerprint || check.prepared !== 0) return false;
  // Only the snapshot's populated tables have storage, so a table with storage
  // is either one of them or one the case wrote to. TRUNCATE gives it new,
  // empty storage, as the snapshot has; truncating all ~60 tables costs ~100 ms.
  const { rows: [written] } = await database.query<{ tables: string[] }>(`
    select coalesce(array_agg(name order by name), '{}') as tables
    from unnest($1::text[]) as name
    where pg_relation_size(name::regclass) > 0 or name = any($2::text[])
  `, [baseline.tables, [...baseline.rows.keys()]]);
  await database.exec('begin; set local session_replication_role = replica');
  try {
    if (written!.tables.length > 0) await database.exec(`truncate ${written!.tables.join(', ')} cascade`);
    for (const [name, blob] of baseline.rows) {
      await database.query(`copy ${name} from '/dev/blob'`, [], { blob });
    }
    if (baseline.sequences) await database.query(baseline.sequences);
    await database.exec('commit');
  } catch (error) {
    await database.exec('rollback');
    throw error;
  }
  return true;
}

export type WorkshopPGliteFileDatabase = Readonly<{
  /**
   * The engine for the next case, in the state a new
   * `createWorkshopPGliteTestDatabase()` engine starts in. Call it once at
   * the start of every case; closing the engine a case received is allowed
   * and costs the next case a new engine.
   */
  reset: () => Promise<WorkshopPGliteTestDatabase>;
  close: () => Promise<void>;
}>;

/**
 * One PGlite engine shared by the cases of a test file, which saves an engine
 * start and snapshot restore per case. `reset()` restores, before each case:
 *
 * - no open transaction: an unfinished one is rolled back;
 * - session state, by `DISCARD ALL`: settings such as
 *   `session_replication_role` and `search_path`, temporary objects, prepared
 *   statements, cursors, LISTEN registrations, advisory locks and `currval`;
 * - every table the case wrote to truncated, and the snapshot's populated
 *   tables refilled with its rows in their original order, without firing
 *   triggers;
 * - every sequence at its snapshot value.
 *
 * Whatever a reset cannot restore it replaces with a new engine: one the
 * case closed, a changed schema (any DDL, role or large object, detected by
 * a catalog digest) and a prepared transaction. Rollback-based isolation was
 * rejected: deferred constraint triggers fire only at a real top-level
 * commit, and `now()` would stop advancing between the transactions of a case.
 * Transaction IDs, OIDs, statistics, dead tuples a case left in a page and
 * the physical layout of the snapshot's few populated tables are not reset;
 * no persistence assertion reads them.
 *
 * Keep a dedicated engine per case for prepared transactions and for cases
 * that need several engines at once.
 */
export async function createWorkshopPGliteFileDatabase(): Promise<WorkshopPGliteFileDatabase> {
  let current = await createWorkshopPGliteTestDatabase();
  let used = false;
  let baseline: SnapshotBaseline | undefined;
  return Object.freeze({
    async reset() {
      baseline ??= await captureBaseline(current.database);
      // A reset that fails part-way leaves an engine only a new one replaces.
      const restored = !used || await restoreBaseline(current.database, baseline).catch(() => false);
      if (!restored) {
        if (!current.database.closed) await current.close();
        current = await createWorkshopPGliteTestDatabase();
      }
      used = true;
      return current;
    },
    close: async () => {
      if (!current.database.closed) await current.close();
    },
  });
}

/**
 * A file database for the calling test file, started by the first `reset()`
 * and closed after the file's last case. Call it at the file's top level and
 * `reset()` at the start of every case, before seeding.
 */
export function useWorkshopPGliteFileDatabase(): Pick<WorkshopPGliteFileDatabase, 'reset'> {
  let fileDatabase: Promise<WorkshopPGliteFileDatabase> | undefined;
  afterAll(async () => {
    const open = fileDatabase;
    fileDatabase = undefined;
    if (open) await (await open).close();
  });
  return Object.freeze({
    reset: async () => {
      fileDatabase ??= createWorkshopPGliteFileDatabase().catch((error: unknown) => {
        fileDatabase = undefined;
        throw error;
      });
      return (await fileDatabase).reset();
    },
  });
}

/** Use only when seeding or corrupting fixtures that must bypass triggers and foreign keys. */
export async function withReplicaFixtureWrites<Result>(
  database: Pick<PGlite, 'exec'>,
  operation: () => Promise<Result>,
): Promise<Result> {
  await database.exec('set session_replication_role = replica');
  try {
    return await operation();
  } finally {
    await database.exec('set session_replication_role = origin');
  }
}
