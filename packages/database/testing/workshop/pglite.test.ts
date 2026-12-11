import { afterEach, describe, expect, it } from 'vitest';

import {
  seedWorkshopProfileUsage,
  seedWorkshopPublisherProfile,
} from './fixtures';

import {
  createWorkshopPGliteTestDatabase as createColdDatabase,
  readWorkshopTestExpectedMigrationJournal,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/tooling/workshop/local-pglite';
import {
  createWorkshopPGliteFileDatabase,
  type WorkshopPGliteFileDatabase,
} from './file-database';
import { createWorkshopPGliteTestDatabase } from './pglite';

const databases: WorkshopPGliteTestDatabase[] = [];
const fileDatabases: WorkshopPGliteFileDatabase[] = [];

afterEach(async () => {
  for (const database of databases.splice(0)) {
    if (!database.database.closed) await database.close();
  }
  for (const fileDatabase of fileDatabases.splice(0)) await fileDatabase.close();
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

async function createFileDatabase() {
  const fileDatabase = await createWorkshopPGliteFileDatabase();
  fileDatabases.push(fileDatabase);
  return fileDatabase;
}

/** What a case can observe of the state a reset promises to restore. */
async function observeResetState(database: WorkshopPGliteTestDatabase) {
  const { rows: tables } = await database.database.query<{ name: string }>(`
    select format('%I.%I', schemaname, relname) as name from pg_stat_user_tables order by 1
  `);
  const rowCounts: Record<string, number> = {};
  for (const { name } of tables) {
    rowCounts[name] = (await database.database.query<{ count: number }>(
      `select count(*)::int as count from ${name}`,
    )).rows[0]!.count;
  }
  const query = async (statement: string) => (await database.database.query(statement)).rows;
  return {
    inTransaction: database.database.isInTransaction(),
    rowCounts,
    journal: await readJournal(database),
    sequences: await query(`
      select schemaname, sequencename, last_value from pg_sequences order by 1, 2
    `),
    settings: await query(`select name, setting from pg_settings order by name`),
    session: await query(`
      select (select count(*)::int from pg_listening_channels()) as listening,
        (select count(*)::int from pg_locks where locktype = 'advisory') as "advisoryLocks",
        (select count(*)::int from pg_prepared_statements) as "preparedStatements",
        (select count(*)::int from pg_cursors) as cursors,
        (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname ~ '^pg_temp_') as "temporaryRelations"
    `),
  };
}

/** Leaves rows, sequence values and session state behind, mid-transaction. */
async function dirtyEngine(database: WorkshopPGliteTestDatabase) {
  await seedWorkshopPublisherProfile(database, { profileId: '019b1022-8a8e-7a86-96e8-3d458ac30001' });
  await database.database.exec(`
    select nextval('workshop_registry_generation_seq');
    select nextval('workshop_trusted_catalog_revision_seq');
    delete from drizzle.__workshop_migrations where id = (select max(id) from drizzle.__workshop_migrations);
    set timezone = 'Asia/Tokyo';
    set search_path = drizzle;
    create temporary table fixture_scratch (value text);
    listen fixture_channel;
    select pg_advisory_lock(42);
    prepare fixture_statement as select 1;
    begin;
    declare fixture_cursor cursor with hold for select 1;
    set session_replication_role = replica;
  `);
}

describe('file-scoped PGlite test databases', () => {
  it('restores the state a new engine starts in, on the same engine', async () => {
    const fresh = await createDatabase();
    // Triggers load PL/pgSQL, which registers its settings at their defaults.
    await fresh.database.exec('do $$ begin end $$');
    const fileDatabase = await createFileDatabase();
    const first = await fileDatabase.reset();
    await dirtyEngine(first);

    const second = await fileDatabase.reset();

    expect(second.database).toBe(first.database);
    expect(await observeResetState(second)).toEqual(await observeResetState(fresh));
  });

  it('enforces foreign keys and triggers again after a reset', async () => {
    const fileDatabase = await createFileDatabase();
    await dirtyEngine(await fileDatabase.reset());
    const database = await fileDatabase.reset();

    await expect(seedWorkshopProfileUsage(database, { profileId: '019b1022-8a8e-7a86-96e8-3d458ac30002' }))
      .rejects.toThrow();
  });

  it.each([
    ['creates a table', 'create table fixture_probe (value text)'],
    ['alters a column', 'alter table drizzle.__workshop_migrations rename column created_at to renamed_at'],
    ['replaces a function', `
      create or replace function workshop_try_public_display_name(value text) returns text
      language sql as $$ select value $$
    `],
    ['creates a schema', 'create schema fixture_schema'],
    ['creates a role', 'create role fixture_role'],
    ['leaves a trigger disabled', 'alter table workshop_authoring_drafts disable trigger user'],
  ])('starts a new engine after a case that %s', async (_case, statement) => {
    const fileDatabase = await createFileDatabase();
    const first = await fileDatabase.reset();
    await first.database.exec(statement);

    const second = await fileDatabase.reset();

    expect(second.database).not.toBe(first.database);
    expect(first.database.closed).toBe(true);
    expect(await readJournal(second)).toEqual(readWorkshopTestExpectedMigrationJournal());
    expect((await second.database.query(`
      select to_regclass('public.fixture_probe') as relation,
        (select count(*)::int from pg_namespace where nspname = 'fixture_schema') as schemas,
        (select count(*)::int from pg_roles where rolname = 'fixture_role') as roles
    `)).rows).toEqual([{ relation: null, schemas: 0, roles: 0 }]);
  });

  it('keeps the engine after a case disables a trigger and enables it again', async () => {
    const fileDatabase = await createFileDatabase();
    const first = await fileDatabase.reset();
    await first.database.exec(`
      alter table workshop_authoring_drafts disable trigger user;
      alter table workshop_authoring_drafts enable trigger user;
    `);

    expect((await fileDatabase.reset()).database).toBe(first.database);
  });

  it('starts a new engine after a case closes its engine', async () => {
    const fileDatabase = await createFileDatabase();
    const first = await fileDatabase.reset();
    await first.close();

    const second = await fileDatabase.reset();

    expect(second.database.closed).toBe(false);
    expect(await readJournal(second)).toEqual(readWorkshopTestExpectedMigrationJournal());
  });
});
