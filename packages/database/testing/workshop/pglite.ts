import { PGlite } from '@electric-sql/pglite';

import { createWorkshopPGliteTestDatabase as createDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';

let migratedData: Blob | undefined;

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
  const database = await createDatabase(options.preparedTransactions
    ? new PGlite({
        ...(migratedData === undefined ? {} : { loadDataDir: migratedData }),
        startParams: [...PGlite.defaultStartParams, '-c', 'max_prepared_transactions=4'],
      })
    : migratedData);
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
