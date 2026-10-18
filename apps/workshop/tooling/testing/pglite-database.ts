import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as schema from '@/platform/database/schema';
import type {
  WorkshopDatabase,
  WorkshopDatabaseExecutor,
} from '@/platform/database/server';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';

import { readWorkshopMigrationPlan } from '../database/migration-contract';

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../drizzle',
);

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

export async function createWorkshopPGliteTestDatabase(): Promise<
  WorkshopPGliteTestDatabase
> {
  const database = new PGlite();
  let closed = false;

  try {
    const drizzleDatabase = drizzle(database, { schema });
    await migrate(drizzleDatabase, {
      migrationsFolder,
      migrationsSchema: 'drizzle',
      migrationsTable: '__workshop_migrations',
    });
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
