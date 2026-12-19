import { randomUUID } from 'node:crypto';

import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createWorkshopPGliteTestDatabase } from '@daoyuan/database/testing/workshop/pglite';
import {
  workshopPackageReleaseEntryKind,
  workshopPackageReleaseEntryOrderGroup,
} from '@daoyuan/database/workshop/schema';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryKindsAt,
} from '@daoyuan/domain/entry-content';
import { WORKSHOP_ENTRY_KINDS } from '@daoyuan/domain/entry-content/kinds';
import {
  WORKSHOP_ENTRY_ORDER_GROUPS,
  workshopEntryArchivePath,
  workshopEntryOrderGroup,
} from '@daoyuan/domain/entry-content/facts';

/**
 * SQL keeps relational entry-kind, ordering and path bindings. PostgreSQL
 * persists enum values, so Database declares them as frozen literals; compare
 * them and the migrated constraints with their owning entry-content facts.
 * Envelope versions and formats are validated and tested by the owning codecs.
 */
let testDatabase: Awaited<ReturnType<typeof createWorkshopPGliteTestDatabase>>;
let database: PGlite;

beforeAll(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  database = testDatabase.database;
});

afterAll(async () => {
  await testDatabase?.close();
});

async function enumLabels(typeName: string): Promise<readonly string[]> {
  const { rows } = await database.query<{ enumlabel: string }>(`
    select e.enumlabel from pg_type t join pg_enum e on e.enumtypid = t.oid
    where t.typname = $1 order by e.enumsortorder
  `, [typeName]);
  return rows.map(({ enumlabel }) => enumlabel);
}

/**
 * Whether one CHECK constraint admits a row whose other columns are NULL. A
 * CHECK passes unless its expression is false, so NULL columns never decide.
 */
async function admits(table: string, constraint: string, row: Readonly<Record<string, unknown>>): Promise<boolean> {
  const { rows: [definition] } = await database.query<{ definition: string }>(`
    select pg_get_constraintdef(c.oid) as definition from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    where t.relname = $1 and c.conname = $2 and c.contype = 'c'
  `, [table, constraint]);
  if (!definition) throw new Error(`Missing constraint ${table}.${constraint}`);
  const expression = definition.definition.replace(/^CHECK /u, '');
  const { rows: [result] } = await database.query<{ admitted: boolean }>(
    `select (${expression}) is distinct from false as admitted
      from jsonb_populate_record(null::public.${table}, $1::jsonb)`,
    [JSON.stringify(row)],
  );
  return result!.admitted;
}

const entryId = () => `entry_${randomUUID()}`;
const releaseEntry = (kind: string, orderGroup: string, archivePath: string) => ({
  operation: 'add',
  kind,
  order_group: orderGroup,
  archive_path: archivePath,
  ordinal: 0,
  default_enabled: true,
  byte_length: 1,
  content_hash: 'a'.repeat(64),
});

describe('Workshop release-entry storage and entry-content facts', () => {
  const kinds = workshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION);

  it('declares and stores exactly the entry kinds and order groups, in their order', async () => {
    expect(workshopPackageReleaseEntryKind.enumValues).toEqual(WORKSHOP_ENTRY_KINDS);
    expect(await enumLabels('workshop_package_release_entry_kind')).toEqual(WORKSHOP_ENTRY_KINDS);
    expect(workshopPackageReleaseEntryOrderGroup.enumValues).toEqual(WORKSHOP_ENTRY_ORDER_GROUPS);
    expect(await enumLabels('workshop_package_release_entry_order_group')).toEqual(WORKSHOP_ENTRY_ORDER_GROUPS);
  });

  it('admits each kind only in its own order group and archive directory', async () => {
    for (const kind of kinds) {
      const archivePath = workshopEntryArchivePath(kind, entryId());
      for (const orderGroup of WORKSHOP_ENTRY_ORDER_GROUPS) {
        expect(await admits(
          'workshop_package_release_entries',
          'workshop_package_release_entries_order_shape',
          releaseEntry(kind, orderGroup, archivePath),
        ), `${kind} in ${orderGroup}`).toBe(orderGroup === workshopEntryOrderGroup(kind));
      }
      expect(await admits(
        'workshop_package_release_entries',
        'workshop_package_release_entries_path',
        releaseEntry(kind, workshopEntryOrderGroup(kind), archivePath),
      ), archivePath).toBe(true);
    }
    expect(await admits(
      'workshop_package_release_entries',
      'workshop_package_release_entries_path',
      releaseEntry(kinds[0]!, workshopEntryOrderGroup(kinds[0]!), `unknown/${entryId()}.json`),
    )).toBe(false);
  });
});
