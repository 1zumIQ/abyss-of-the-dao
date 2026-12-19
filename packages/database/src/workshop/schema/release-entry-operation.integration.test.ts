import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import { withReplicaFixtureWrites } from '@daoyuan/database/testing/workshop/pglite';
import { freezeWorkshopMigrationLineage } from '@daoyuan/database/tooling/workshop/current-lineage-verifier';
import { readWorkshopMigrationPlan } from '@daoyuan/database/tooling/workshop/migration-contract';

const orderShape = 'workshop_package_release_entries_order_shape';
const checkViolation = { code: '23514', constraint: orderShape };
const releaseId = '01890d57-02d8-7cc1-98a1-123456789a01';
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789a02';
const replacementMigrationTag = '20261215124610_contract_release_entry_replacements';

type ReleaseEntryRow = Readonly<{
  operation?: 'add' | 'replace';
  orderGroup: string | null;
  ordinal: number | null;
  defaultEnabled: boolean | null;
  targetOwnerId: string | null;
  targetEntryId: string | null;
}>;

const addition: ReleaseEntryRow = {
  operation: 'add',
  orderGroup: 'regex',
  ordinal: 0,
  defaultEnabled: true,
  targetOwnerId: null,
  targetEntryId: null,
};
const replacement: ReleaseEntryRow = {
  operation: 'replace',
  orderGroup: null,
  ordinal: null,
  defaultEnabled: null,
  targetOwnerId: 'daoyuan.core',
  targetEntryId: 'daoyuan.regex.some_name',
};

let entryCount = 0;

/**
 * Inserts one regex release entry. Replica mode skips the release and entry
 * identity foreign keys; CHECK and NOT NULL constraints still apply.
 */
async function insertReleaseEntry(database: PGlite, row: ReleaseEntryRow): Promise<string> {
  entryCount += 1;
  const entryId = `01890d57-02d8-7cc1-98a1-${String(entryCount).padStart(12, '0')}`;
  await withReplicaFixtureWrites(database, () => database.query(`
    insert into workshop_package_release_entries (
      release_id, package_record_id, entry_id, kind, archive_path, content_hash, byte_length,
      operation, order_group, ordinal, default_enabled, target_owner_id, target_entry_id
    ) values (
      $1, $2, $3, 'regex', $4, $5, 1,
      coalesce($6::workshop_package_release_entry_operation, 'add'),
      $7, $8, $9, $10, $11
    )
  `, [
    releaseId, packageRecordId, entryId, `regex/entry_${entryId}.json`, 'a'.repeat(64),
    row.operation ?? null, row.orderGroup, row.ordinal, row.defaultEnabled,
    row.targetOwnerId, row.targetEntryId,
  ]));
  return entryId;
}

describe('Workshop release entry operations', () => {
  const fileDatabase = shareWorkshopPGliteDatabaseAcrossFile();
  let database: PGlite;

  beforeEach(async () => {
    database = (await fileDatabase.reset()).database;
  });

  it('stores an addition with its order and default switch', async () => {
    const entryId = await insertReleaseEntry(database, addition);
    const { rows } = await database.query(`
      select operation, order_group, ordinal, default_enabled, target_owner_id, target_entry_id
      from workshop_package_release_entries where entry_id = $1
    `, [entryId]);
    expect(rows).toEqual([{
      operation: 'add',
      order_group: 'regex',
      ordinal: 0,
      default_enabled: true,
      target_owner_id: null,
      target_entry_id: null,
    }]);
  });

  it('defaults an entry without an operation to an addition', async () => {
    const entryId = await insertReleaseEntry(database, { ...addition, operation: undefined });
    const { rows } = await database.query<{ operation: string }>(
      'select operation from workshop_package_release_entries where entry_id = $1',
      [entryId],
    );
    expect(rows).toEqual([{ operation: 'add' }]);
  });

  it('stores a replacement with its target instead of an order and default switch', async () => {
    const builtInTarget = await insertReleaseEntry(database, replacement);
    const packageTarget = await insertReleaseEntry(database, {
      ...replacement,
      targetOwnerId: `mod:pub_v1_${'a'.repeat(32)}.snow`,
      targetEntryId: 'entry_01890d57-02d8-7cc1-98a1-123456789a03',
    });
    const { rows } = await database.query(`
      select operation, order_group, ordinal, default_enabled, target_owner_id, target_entry_id
      from workshop_package_release_entries where entry_id = any($1::uuid[])
      order by target_owner_id
    `, [[builtInTarget, packageTarget]]);
    expect(rows).toEqual([
      {
        operation: 'replace',
        order_group: null,
        ordinal: null,
        default_enabled: null,
        target_owner_id: 'daoyuan.core',
        target_entry_id: 'daoyuan.regex.some_name',
      },
      {
        operation: 'replace',
        order_group: null,
        ordinal: null,
        default_enabled: null,
        target_owner_id: `mod:pub_v1_${'a'.repeat(32)}.snow`,
        target_entry_id: 'entry_01890d57-02d8-7cc1-98a1-123456789a03',
      },
    ]);
  });

  it.each<[string, ReleaseEntryRow]>([
    ['a replacement with an order group', { ...replacement, orderGroup: 'regex' }],
    ['a replacement with an ordinal', { ...replacement, ordinal: 0 }],
    ['a replacement with a default switch', { ...replacement, defaultEnabled: true }],
    ['a replacement without a target owner', { ...replacement, targetOwnerId: null }],
    ['a replacement without a target entry', { ...replacement, targetEntryId: null }],
    ['an addition with a target owner', { ...addition, targetOwnerId: 'daoyuan.core' }],
    ['an addition with a target entry', { ...addition, targetEntryId: 'daoyuan.regex.some_name' }],
    ['an addition without an order group', { ...addition, orderGroup: null }],
    ['an addition without an ordinal', { ...addition, ordinal: null }],
    ['an addition without a default switch', { ...addition, defaultEnabled: null }],
    ['an addition with a negative ordinal', { ...addition, ordinal: -1 }],
    ['an addition in another kind\'s order group', { ...addition, orderGroup: 'script' }],
  ])('rejects %s', async (_description, row) => {
    await expect(insertReleaseEntry(database, row)).rejects.toMatchObject(checkViolation);
  });
});

describe('Workshop release entry operation migration', () => {
  const directories: string[] = [];

  afterEach(async () => {
    await Promise.all(directories.splice(0).map(
      (directory) => rm(directory, { recursive: true, force: true }),
    ));
  });

  async function freezeLineage(migrationCount?: number): Promise<string> {
    const directory = await mkdtemp(join(tmpdir(), 'workshop-release-entry-operation-'));
    directories.push(directory);
    return (await freezeWorkshopMigrationLineage(directory, migrationCount)).folder;
  }

  async function migrateTo(database: PGlite, migrationsFolder: string): Promise<void> {
    await migrate(drizzle(database), {
      migrationsFolder,
      migrationsSchema: 'drizzle',
      migrationsTable: '__workshop_migrations',
    });
  }

  it('reads an entry stored before the migration as an addition', async () => {
    const migrationIndex = readWorkshopMigrationPlan()
      .findIndex(({ tag }) => tag === replacementMigrationTag);
    expect(migrationIndex).toBeGreaterThan(0);
    const database = new PGlite();
    try {
      await migrateTo(database, await freezeLineage(migrationIndex));
      const operationColumns = `
        select count(*)::int as count from information_schema.columns
        where table_name = 'workshop_package_release_entries' and column_name = 'operation'
      `;
      expect((await database.query(operationColumns)).rows).toEqual([{ count: 0 }]);
      const entryId = '01890d57-02d8-7cc1-98a1-123456789a04';
      await withReplicaFixtureWrites(database, () => database.query(`
        insert into workshop_package_release_entries (
          release_id, package_record_id, entry_id, kind, order_group, ordinal,
          archive_path, default_enabled, content_hash, byte_length
        ) values ($1, $2, $3, 'worldbook', 'worldbook', 3, $4, false, $5, 7)
      `, [releaseId, packageRecordId, entryId, `worldbooks/entry_${entryId}.json`, 'b'.repeat(64)]));

      await migrateTo(database, await freezeLineage());
      expect((await database.query(operationColumns)).rows).toEqual([{ count: 1 }]);

      const { rows } = await database.query(`
        select operation, order_group, ordinal, default_enabled, target_owner_id, target_entry_id
        from workshop_package_release_entries where entry_id = $1
      `, [entryId]);
      expect(rows).toEqual([{
        operation: 'add',
        order_group: 'worldbook',
        ordinal: 3,
        default_enabled: false,
        target_owner_id: null,
        target_entry_id: null,
      }]);
    } finally {
      await database.close();
    }
  });
});
