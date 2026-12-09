import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PGlite } from '@electric-sql/pglite';

import { createWorkshopPGliteTestDatabase as createDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { workshopMigrationsFolder } from '@daoyuan/database/tooling/workshop/migration-contract';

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
  const cachePath = snapshotPath();
  try {
    // The trailing digest detects truncated archives and damaged database pages
    // before passing them to Postgres, which reads most pages only on demand.
    const bytes = readFileSync(cachePath);
    const tar = bytes.subarray(0, -32);
    if (createHash('sha256').update(tar).digest().equals(bytes.subarray(-32))) {
      return new Blob([tar]);
    }
    rmSync(cachePath, { force: true });
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A missing or unreadable cache is regenerated below.
  } catch {}

  const database = await createDatabase();
  let data: Blob;
  try {
    data = await database.database.dumpDataDir('none');
  } finally {
    await database.close();
  }
  const temporary = cachePath + '.' + process.pid + '.' + randomUUID() + '.tmp';
  try {
    mkdirSync(dirname(cachePath), { recursive: true, mode: 0o700 });
    const tar = Buffer.from(await data.arrayBuffer());
    writeFileSync(temporary, Buffer.concat([tar, createHash('sha256').update(tar).digest()]), { flag: 'wx', mode: 0o600 });
    renameSync(temporary, cachePath);
  } catch {
    // A parallel writer or unwritable temp directory does not prevent in-memory reuse.
    try {
      rmSync(temporary, { force: true });
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- An inaccessible cache directory leaves nothing to remove; the data is still returned.
    } catch {}
  }
  return data;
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
