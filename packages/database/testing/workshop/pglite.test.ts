import { afterEach, describe, expect, it } from 'vitest';

import {
  createWorkshopPGliteTestDatabase as createColdDatabase,
  readWorkshopTestExpectedMigrationJournal,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/tooling/workshop/local-pglite';
import { createWorkshopPGliteTestDatabase } from './pglite';

const databases: WorkshopPGliteTestDatabase[] = [];

afterEach(async () => {
  for (const database of databases.splice(0)) {
    if (!database.database.closed) await database.close();
  }
});

async function createDatabase() {
  const database = await createWorkshopPGliteTestDatabase();
  databases.push(database);
  return database;
}

async function readJournal(database: WorkshopPGliteTestDatabase) {
  return (await database.database.query(`
    select id::text, hash, created_at::text as "createdAt"
    from drizzle.__workshop_migrations order by drizzle.__workshop_migrations.id
  `)).rows;
}

describe('independent PGlite test databases', () => {
  it('preserves the complete journal produced by cold committed migrations', async () => {
    const cold = await createColdDatabase();
    databases.push(cold);
    const loaded = await createDatabase();
    expect(await readJournal(cold)).toEqual(readWorkshopTestExpectedMigrationJournal());
    expect(await readJournal(loaded)).toEqual(await readJournal(cold));
  });

  it('isolates schema, writes and close between engines and later tests', async () => {
    const first = await createDatabase();
    const second = await createDatabase();
    await first.database.exec(`
      create table fixture_probe (value text not null);
      insert into fixture_probe values ('first');
    `);
    expect((await second.database.query(`
      select to_regclass('public.fixture_probe') as relation
    `)).rows).toEqual([{ relation: null }]);
    await second.database.exec(`
      create table fixture_probe (value text not null);
      insert into fixture_probe values ('second');
    `);
    await first.close();
    await first.close();
    expect(first.database.closed).toBe(true);
    expect((await second.database.query('select value from fixture_probe')).rows)
      .toEqual([{ value: 'second' }]);
    const next = await createDatabase();
    expect((await next.database.query(`
      select to_regclass('public.fixture_probe') as relation
    `)).rows).toEqual([{ relation: null }]);
  });

  it('closes a failed migration instance without contaminating the next database', async () => {
    const failed = await createDatabase();
    await failed.database.exec(`
      alter table drizzle.__workshop_migrations
      rename column created_at to broken_created_at
    `);
    await expect(createColdDatabase(failed.database)).rejects.toThrow();
    expect(failed.database.closed).toBe(true);
    const next = await createDatabase();
    expect(await readJournal(next)).toEqual(readWorkshopTestExpectedMigrationJournal());
  });
});
