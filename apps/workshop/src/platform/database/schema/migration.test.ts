import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

const workshopRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../');
const migrationDirectory = resolve(workshopRoot, 'drizzle');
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

const baselineSql = readFileSync(
  resolve(migrationDirectory, baselineMigration),
  'utf8',
);
const integritySql = readFileSync(
  resolve(migrationDirectory, integrityMigration),
  'utf8',
);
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

  it('keeps Drizzle structure separate from final database authority', () => {
    expect(baselineSql).toContain(
      "current_schema() IS DISTINCT FROM 'public'",
    );
    expect(baselineSql).toContain(
      'Workshop migrations require public as the current schema',
    );
    expect(baselineSql.match(/^CREATE TABLE /gmu) ?? []).toHaveLength(43);
    expect(baselineSql).toContain(
      'CREATE SEQUENCE "public"."workshop_registry_generation_seq"',
    );
    expect(baselineSql).toContain(
      'CREATE SEQUENCE "public"."workshop_registry_queue_ordinal_seq"',
    );
    expect(baselineSql).toMatch(
      /ADD CONSTRAINT "workshop_release_publication_objects_asset_fk" FOREIGN KEY \("package_record_id","asset_id"\) REFERENCES "public"\."workshop_package_asset_identities"\("package_record_id","asset_id"\) ON DELETE no action ON UPDATE no action DEFERRABLE INITIALLY DEFERRED;/u,
    );
    expect(baselineSql).toContain(
      'workshop_package_version_workflows_package_created_idx',
    );
    expect(baselineSql).toContain(
      'workshop_registry_requests_claim_idx',
    );

    const prerequisiteFunctions = baselineSql.match(
      /^CREATE OR REPLACE FUNCTION /gmu,
    ) ?? [];
    expect(prerequisiteFunctions).toHaveLength(2);
    expect(baselineSql).toContain(
      'FUNCTION public.workshop_utf16_length(value text)',
    );
    expect(baselineSql).toContain(
      'FUNCTION public.workshop_try_public_display_name(value text)',
    );
    expect(
      baselineSql.match(
        /^ SET search_path TO pg_catalog, public, pg_temp$/gmu,
      ) ?? [],
    ).toHaveLength(2);
    expect(baselineSql).not.toContain('SECURITY DEFINER');
    expect(baselineSql).not.toMatch(
      /RENAME CONSTRAINT "[^"]+_not_null"/u,
    );
    expect(baselineSql).not.toMatch(/^CREATE (?:CONSTRAINT )?TRIGGER /gmu);
  });

  it('owns final integrity functions and triggers without repeating bootstrap helpers', () => {
    expect(
      integritySql.match(/^CREATE OR REPLACE FUNCTION /gmu) ?? [],
    ).toHaveLength(75);
    expect(
      integritySql.match(/^CREATE (?:CONSTRAINT )?TRIGGER /gmu) ?? [],
    ).toHaveLength(86);
    expect(
      integritySql.match(/^CREATE CONSTRAINT TRIGGER /gmu) ?? [],
    ).toHaveLength(24);
    expect(
      integritySql.match(
        /^ SET search_path TO pg_catalog, public, pg_temp$/gmu,
      ) ?? [],
    ).toHaveLength(75);
    expect(integritySql).not.toContain('SECURITY DEFINER');
    expect(integritySql).not.toContain(
      'FUNCTION public.workshop_utf16_length(value text)',
    );
    expect(integritySql).not.toContain(
      'FUNCTION public.workshop_try_public_display_name(value text)',
    );
    expect(integritySql.match(/DEFERRABLE INITIALLY DEFERRED/gmu) ?? [])
      .toHaveLength(24);
    expect(integritySql).toContain(
      'CREATE OR REPLACE FUNCTION public.workshop_guard_validation_ruleset',
    );
    expect(integritySql).toContain(
      'CREATE OR REPLACE FUNCTION public.workshop_guard_registry_snapshot',
    );
    expect(integritySql).toContain(
      'CREATE OR REPLACE FUNCTION public.workshop_sync_private_image_reference_count',
    );
    expect(integritySql).toContain(
      'ENABLE ALWAYS TRIGGER workshop_publisher_profiles_public_projection_guard',
    );
  });

  it('contains executable literals and current image retention rules', () => {
    const migrationSql = `${baselineSql}\n${integritySql}`;
    expect(migrationSql).not.toMatch(/\$\d+/u);
    expect(migrationSql).toContain(
      '"retention_policy_version" smallint DEFAULT 2 NOT NULL',
    );
    expect(migrationSql).toContain(
      'New Workshop image uploads require the current retention policy',
    );
    expect(migrationSql).toContain("interval '6 hours'");
    expect(migrationSql).toContain(
      'workshop_upload_intents_reserved_bytes_range',
    );
    expect(migrationSql).toContain(
      'workshop_private_image_objects_reconciliation_guard',
    );
  });
});
