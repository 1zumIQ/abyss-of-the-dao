import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import * as z from 'zod';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../');
const migrationDirectory = resolve(packageRoot, 'migrations/workshop');
const migrationMetaDirectory = resolve(migrationDirectory, 'meta');
const migrations = readdirSync(migrationDirectory)
  .filter((name) => name.endsWith('.sql'))
  .sort();
const baselineMigration = migrations.find((name) =>
  name.endsWith('_workshop_database_baseline.sql'));
const integrityMigration = migrations.find((name) =>
  name.endsWith('_workshop_database_integrity.sql'));

if (!baselineMigration || !integrityMigration) {
  throw new Error('Workshop rebaseline migrations are incomplete');
}

const journal = z.object({
  entries: z.array(z.object({
    idx: z.number().int().nonnegative(),
    when: z.number().int().positive(),
    tag: z.string(),
  })),
}).parse(JSON.parse(readFileSync(
  resolve(migrationMetaDirectory, '_journal.json'),
  'utf8',
)) as unknown);
const snapshots = readdirSync(migrationMetaDirectory)
  .filter((name) => name.endsWith('_snapshot.json'))
  .sort();
const snapshotSchema = z.object({
  id: z.string().uuid(),
  prevId: z.string().uuid(),
}).passthrough();
const snapshotDocuments = snapshots.map((name) => ({
  name,
  document: snapshotSchema.parse(JSON.parse(readFileSync(
    resolve(migrationMetaDirectory, name),
    'utf8',
  )) as unknown),
}));

describe('Workshop database rebaseline', () => {
  it('keeps the initial structural baseline followed by its integrity migration', () => {
    expect(migrations.slice(0, 2)).toEqual([
      baselineMigration,
      integrityMigration,
    ]);
    expect(
      migrations.filter((name) =>
        name.endsWith('_workshop_database_baseline.sql')),
    ).toEqual([baselineMigration]);
    expect(
      migrations.filter((name) =>
        name.endsWith('_workshop_database_integrity.sql')),
    ).toEqual([integrityMigration]);
    expect(baselineMigration).toMatch(
      /^\d{14}_workshop_database_baseline\.sql$/u,
    );
    expect(integrityMigration).toMatch(
      /^\d{14}_workshop_database_integrity\.sql$/u,
    );
    expect(journal.entries.map(({ idx, tag }) => ({ idx, tag }))).toEqual(
      migrations.map((migration, idx) => ({
        idx,
        tag: migration.replace(/\.sql$/u, ''),
      })),
    );
    expect(journal.entries.every(
      ({ when }, index, entries) =>
        index === 0 || when > entries[index - 1]!.when,
    )).toBe(true);
  });

  it('maps every migration prefix to one snapshot in a rooted chain', () => {
    const migrationPrefixes = migrations.map((migration) =>
      migration.slice(0, 14));
    expect(new Set(migrationPrefixes).size).toBe(migrations.length);
    expect(snapshots).toEqual(
      migrationPrefixes.map((prefix) => `${prefix}_snapshot.json`),
    );
    expect(new Set(snapshotDocuments.map(({ document }) => document.id)).size)
      .toBe(snapshotDocuments.length);

    let expectedPreviousId = '00000000-0000-0000-0000-000000000000';
    for (const { document } of snapshotDocuments) {
      expect(document.prevId).toBe(expectedPreviousId);
      expectedPreviousId = document.id;
    }

    const [baselineSnapshot, integritySnapshot] = snapshotDocuments;
    const withoutIdentity = (document: Record<string, unknown>) =>
      Object.fromEntries(
        Object.entries(document).filter(
          ([key]) => key !== 'id' && key !== 'prevId',
        ),
      );
    const baselineStructure = withoutIdentity(baselineSnapshot!.document);
    const integrityStructure = withoutIdentity(integritySnapshot!.document);
    expect(integrityStructure).toEqual(baselineStructure);
  });

});
