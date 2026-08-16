import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  createWorkshopCatalogManifest,
  readWorkshopCatalog,
  summarizeWorkshopCatalog,
} from '../../../../tooling/testing/database-catalog';
import {
  readWorkshopConsolidationReference,
} from '../../../../tooling/testing/database-consolidation-reference';
import {
  verifyWorkshopCatalogPolicy,
} from '../../../../tooling/database/current-lineage-verifier';

const sourceMigrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../drizzle',
);
const journalSchema = z.object({
  version: z.string(),
  dialect: z.literal('postgresql'),
  entries: z.array(z.object({
    idx: z.number().int().nonnegative(),
    version: z.string(),
    when: z.number().int().positive(),
    tag: z.string(),
    breakpoints: z.boolean(),
  })),
});

async function createInitialRebaselineFolder(): Promise<Readonly<{
  folder: string;
  migrationCount: number;
}>> {
  const temporaryDirectory = await mkdtemp(
    join(tmpdir(), 'daoyuan-workshop-initial-rebaseline-'),
  );
  const journal = journalSchema.parse(JSON.parse(await readFile(
    resolve(sourceMigrationsFolder, 'meta/_journal.json'),
    'utf8',
  )) as unknown);
  const entries = journal.entries.slice(0, 2);
  if (
    entries[0]?.tag.endsWith('_workshop_database_baseline') !== true
    || entries[1]?.tag.endsWith('_workshop_database_integrity') !== true
  ) {
    throw new Error('Workshop initial rebaseline pair is missing or reordered');
  }

  await mkdir(resolve(temporaryDirectory, 'meta'));
  await Promise.all(entries.map(({ tag }) =>
    copyFile(
      resolve(sourceMigrationsFolder, `${tag}.sql`),
      resolve(temporaryDirectory, `${tag}.sql`),
    )));
  await writeFile(
    resolve(temporaryDirectory, 'meta/_journal.json'),
    `${JSON.stringify({ ...journal, entries }, null, 2)}\n`,
  );
  return {
    folder: temporaryDirectory,
    migrationCount: entries.length,
  };
}

describe('Workshop rebaseline catalog', () => {
  it('reproduces the reviewed consolidation target and remains idempotent', async () => {
    const reference = await readWorkshopConsolidationReference();
    const initialRebaseline = await createInitialRebaselineFolder();
    const database = new PGlite();
    const drizzleDatabase = drizzle(database);

    try {
      const migrationOptions = {
        migrationsFolder: initialRebaseline.folder,
        migrationsSchema: 'drizzle',
        migrationsTable: '__workshop_migrations',
      } as const;
      await migrate(drizzleDatabase, migrationOptions);

      const functionSecurity = await database.query<{
        hardened: number;
        invoker: number;
        total: number;
      }>(`
        select
          count(*)::int as total,
          count(*) filter (where not p.prosecdef)::int as invoker,
          count(*) filter (
            where p.proconfig =
              array['search_path=pg_catalog, public, pg_temp']::text[]
          )::int as hardened
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.proname like 'workshop_%'
      `);
      expect(functionSecurity.rows).toEqual([{
        total: reference.target.catalogSummary.functions.count,
        invoker: reference.target.catalogSummary.functions.count,
        hardened: reference.target.catalogSummary.functions.count,
      }]);

      const catalog = await readWorkshopCatalog(database);
      expect(
        summarizeWorkshopCatalog(catalog),
      ).toEqual(reference.target.catalogSummary);
      const manifest = createWorkshopCatalogManifest(catalog);
      expect(manifest.columns).toEqual(reference.target.columns);
      expect(manifest.triggers).toEqual(
        reference.target.retainedTriggers.map(({ key, sha256 }) => ({
          key,
          sha256,
        })),
      );
      expect(verifyWorkshopCatalogPolicy(catalog)).toEqual({
        functionCount: reference.target.catalogSummary.functions.count,
        hardenedInvokerFunctionCount:
          reference.target.catalogSummary.functions.count,
        validatedConstraintCount:
          reference.target.catalogSummary.constraints.count,
        validReadyIndexCount: reference.target.catalogSummary.indexes.count,
        enabledTriggerCount: reference.target.catalogSummary.triggers.count,
      });

      await migrate(drizzleDatabase, migrationOptions);
      const appliedMigrations = await database.query<{ count: number }>(`
        select count(*)::int as count
        from drizzle.__workshop_migrations
      `);
      expect(appliedMigrations.rows).toEqual([{
        count: initialRebaseline.migrationCount,
      }]);
    } finally {
      await database.close();
      await rm(initialRebaseline.folder, { recursive: true, force: true });
    }
  });

  it('rejects a non-empty Workshop database and rolls the final migration back', async () => {
    const initialRebaseline = await createInitialRebaselineFolder();
    const database = new PGlite();
    const drizzleDatabase = drizzle(database);

    try {
      await migrate(drizzleDatabase, {
        migrationsFolder: initialRebaseline.folder,
        migrationsSchema: 'drizzle',
        migrationsTable: '__workshop_migrations',
      });
      await database.exec(`
        insert into workshop_publisher_profiles (
          profile_id, discord_subject_key, publisher_id,
          last_known_username, last_known_display_name
        ) values (
          '01890d57-02d8-7cc1-98a1-123456789abc',
          'dsk_v1_${'b'.repeat(64)}',
          'pub_v1_${'a'.repeat(32)}',
          'snow',
          'Snow'
        )
      `);

      await expect(migrate(drizzleDatabase, {
        migrationsFolder: sourceMigrationsFolder,
        migrationsSchema: 'drizzle',
        migrationsTable: '__workshop_migrations',
      })).rejects.toThrow('requires an empty rebaseline database');

      const result = await database.query<{
        migration_count: number;
        allocation_table: string | null;
        old_usage_column: number;
        new_usage_column: number;
      }>(`
        select
          (select count(*)::int from drizzle.__workshop_migrations)
            as migration_count,
          to_regclass('public.workshop_unpublished_quota_allocations')::text
            as allocation_table,
          (select count(*)::int
            from information_schema.columns
            where table_schema = 'public'
              and table_name = 'workshop_profile_usage'
              and column_name = 'mutable_draft_bytes') as old_usage_column,
          (select count(*)::int
            from information_schema.columns
            where table_schema = 'public'
              and table_name = 'workshop_profile_usage'
              and column_name = 'unpublished_content_bytes') as new_usage_column
      `);
      expect(result.rows).toEqual([{
        migration_count: initialRebaseline.migrationCount,
        allocation_table: null,
        old_usage_column: 1,
        new_usage_column: 0,
      }]);
    } finally {
      await database.close();
      await rm(initialRebaseline.folder, { recursive: true, force: true });
    }
  });
});
