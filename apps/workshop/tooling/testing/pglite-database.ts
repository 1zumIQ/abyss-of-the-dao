import { PGlite } from '@electric-sql/pglite';
import { beforeAll } from 'vitest';

import { createWorkshopPGliteTestDatabase as createDatabase } from '../database/local-pglite';

export * from '../database/local-pglite';

let migratedData: Blob;

beforeAll(async () => {
  // Run the real migrations once per isolated test file, before any test seed.
  const template = await createDatabase();
  try {
    migratedData = await template.database.dumpDataDir('none');
  } finally {
    await template.close();
  }
});

export function createWorkshopPGliteTestDatabase() {
  // Each test owns a fresh engine and writable database; only the Blob is shared.
  return createDatabase(new PGlite({ loadDataDir: migratedData }));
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
