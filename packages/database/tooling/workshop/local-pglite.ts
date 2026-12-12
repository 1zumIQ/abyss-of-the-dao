import * as schema from '@daoyuan/database/workshop/schema';
import type {
  WorkshopDatabase,
  WorkshopDatabaseExecutor,
} from '@daoyuan/database/workshop/contract';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';

import {
  readWorkshopMigrationPlan,
  workshopMigrationsFolder as migrationsFolder,
} from './migration-contract';

export type WorkshopPGliteTestDatabase = Readonly<{
  database: PGlite;
  execute: WorkshopDatabaseExecutor;
  close: () => Promise<void>;
}>;

export function readWorkshopTestExpectedMigrationJournal() {
  return Object.freeze(readWorkshopMigrationPlan().map((migration, index) => (
    Object.freeze({
      id: String(index + 1),
      hash: migration.hash,
      createdAt: String(migration.folderMillis),
    })
  )));
}

export async function createWorkshopPGliteTestDatabase(
  source: PGlite | Blob | { loadDataDir: Blob; startParams?: string[] } = new PGlite(),
): Promise<WorkshopPGliteTestDatabase> {
  const snapshot = source instanceof Blob ? { loadDataDir: source } : source;
  const restored = 'loadDataDir' in snapshot;
  const database = restored ? new PGlite(snapshot) : snapshot;
  let closed = false;

  try {
    const drizzleDatabase = drizzle(database, { schema });
    if (restored) {
      // The snapshot already contains the committed migrations.
      await database.waitReady;
    } else {
      await migrate(drizzleDatabase, {
        migrationsFolder,
        migrationsSchema: 'drizzle',
        migrationsTable: '__workshop_migrations',
      });
    }
    const execute: WorkshopDatabaseExecutor = async (operation) => operation(
      drizzleDatabase as unknown as WorkshopDatabase,
    );

    return {
      database,
      execute,
      close: async () => {
        if (closed) return;
        closed = true;
        await database.close();
      },
    };
  } catch (error) {
    await database.close();
    throw error;
  }
}
