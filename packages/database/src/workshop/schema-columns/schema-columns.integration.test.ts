import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runPromise } from '@daoyuan/effect-kit/run';
import * as schema from '@daoyuan/database/workshop/schema';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import { createWorkshopPGliteTestDatabase } from '@daoyuan/database/testing/workshop/pglite';

import { missingWorkshopSchemaColumns, readWorkshopSchemaColumns, workshopSchemaColumnsCodec } from './index';

let testDatabase: Awaited<ReturnType<typeof createWorkshopPGliteTestDatabase>>;

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
});
afterEach(() => testDatabase.close());

async function missingColumns() {
  const database = drizzle(testDatabase.database, { schema });
  return missingWorkshopSchemaColumns(await runPromise(readWorkshopSchemaColumns(
    database as unknown as Parameters<typeof readWorkshopSchemaColumns>[0],
  )));
}

describe('Workshop schema columns', () => {
  it('finds every column of the current schema once all migrations are applied', async () => {
    expect(await missingColumns()).toEqual([]);
  });

  it('names a column and every column of a table whose migration is not applied', async () => {
    await testDatabase.database.exec(`
      alter table workshop_registry_snapshots drop column publisher_projection_changed;
      drop table workshop_review_presence cascade;
    `);

    expect(await missingColumns()).toEqual([
      'workshop_registry_snapshots.publisher_projection_changed',
      'workshop_review_presence.last_seen_at',
      'workshop_review_presence.package_record_id',
      'workshop_review_presence.reviewer_profile_id',
      'workshop_review_presence.submission_id',
    ]);
  });

  it('accepts columns and tables this version does not read', async () => {
    await testDatabase.database.exec(`
      alter table workshop_registry_snapshots add column added_later text;
      create table workshop_added_later (id integer);
    `);

    expect(await missingColumns()).toEqual([]);
  });

  it('keeps reading the v1 answer of an earlier running version', () => {
    expect(decodeFrozenBytes(
      workshopSchemaColumnsCodec,
      '{"schemaVersion":1,"data":{"workshop_packages":["id","package_id"]}}',
    ).data).toEqual({ workshop_packages: ['id', 'package_id'] });
  });
});
