import type { PGlite } from '@electric-sql/pglite';

import { createWorkshopPGliteTestDatabase as createDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';

export * from '@daoyuan/database/tooling/workshop/local-pglite';

let migratedData: Blob | undefined;

export async function createWorkshopPGliteTestDatabase() {
  const database = await createDatabase(migratedData);
  if (!migratedData) {
    try {
      // Capture the clean schema before the first caller can seed its engine.
      // Later callers restore independent engines; only this Blob is shared.
      migratedData = await database.database.dumpDataDir('none');
    } catch (error) {
      await database.close();
      throw error;
    }
  }
  return database;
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
