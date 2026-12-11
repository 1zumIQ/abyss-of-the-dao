import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PGlite } from '@electric-sql/pglite';

import { createWorkshopPGliteTestDatabase as createDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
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
