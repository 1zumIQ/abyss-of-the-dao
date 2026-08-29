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
import {
  readWorkshopMigrationPlan,
} from '../../../../tooling/database/migration-contract';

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
const drizzleSnapshotSchema = z.object({
  tables: z.record(z.string(), z.object({
    columns: z.record(z.string(), z.unknown()),
  }).passthrough()),
  enums: z.record(z.string(), z.object({
    values: z.array(z.string()),
  }).passthrough()),
}).passthrough();

async function createFinalBaselineFolder(): Promise<Readonly<{
  folder: string;
  migrationCount: number;
}>> {
  const temporaryDirectory = await mkdtemp(
    join(tmpdir(), 'daoyuan-workshop-final-baseline-'),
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
    throw new Error('Workshop final baseline pair is missing or reordered');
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
    const finalBaseline = await createFinalBaselineFolder();
    const database = new PGlite();
    const drizzleDatabase = drizzle(database);

    try {
      const migrationOptions = {
        migrationsFolder: finalBaseline.folder,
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
        count: finalBaseline.migrationCount,
      }]);
    } finally {
      await database.close();
      await rm(finalBaseline.folder, { recursive: true, force: true });
    }
  });

  it('keeps the historical consolidation pair and appends the current rebaseline', () => {
    const plan = readWorkshopMigrationPlan();

    expect(plan.map(({ tag, phase }) => ({ tag, phase }))).toEqual([
      {
        tag: '20260813170247_workshop_database_baseline',
        phase: 'baseline',
      },
      {
        tag: '20260813170249_workshop_database_integrity',
        phase: 'integrity',
      },
      {
        tag: '20260826142439_rebaseline_event_driven_assets',
        phase: 'rebaseline',
      },
      {
        tag: '20260829041916_rebaseline_published_submission_private_assets',
        phase: 'rebaseline',
      },
    ]);
  });

  it('preserves the current schema in the latest custom-SQL rebaseline snapshot', async () => {
    const [previousSnapshot, latestSnapshot] = await Promise.all([
      '20260826142439_snapshot.json',
      '20260829041916_snapshot.json',
    ].map(async (snapshotName) => drizzleSnapshotSchema.parse(JSON.parse(
      await readFile(resolve(sourceMigrationsFolder, 'meta', snapshotName), 'utf8'),
    ) as unknown)));

    expect(Object.keys(latestSnapshot.tables).sort())
      .toEqual(Object.keys(previousSnapshot.tables).sort());
    expect(Object.keys(latestSnapshot.enums).sort())
      .toEqual(Object.keys(previousSnapshot.enums).sort());
    expect(latestSnapshot.tables['public.workshop_package_creation_intents'])
      .toBeDefined();
  });

  it('records only the current event-driven asset contract in the appended snapshot', async () => {
    const snapshot = drizzleSnapshotSchema.parse(JSON.parse(await readFile(
      resolve(
        sourceMigrationsFolder,
        'meta/20260826142439_snapshot.json',
      ),
      'utf8',
    )) as unknown);
    const uploadColumns = snapshot.tables[
      'public.workshop_image_upload_intents'
    ]?.columns;
    const privateObjectColumns = snapshot.tables[
      'public.workshop_private_image_objects'
    ]?.columns;
    const normalizationPermitColumns = snapshot.tables[
      'public.workshop_image_normalization_permits'
    ]?.columns;

    expect(uploadColumns).toBeDefined();
    expect(privateObjectColumns).toBeDefined();
    expect(normalizationPermitColumns).toBeDefined();
    expect(Object.keys(uploadColumns ?? {})).toEqual(expect.arrayContaining([
      'declared_media_type',
      'upload_deadline_at',
    ]));
    expect(Object.keys(uploadColumns ?? {})).not.toEqual(expect.arrayContaining([
      'quarantine_pathname',
      'uploaded_etag',
      'raw_reconcile_until_at',
      'raw_reconciled_at',
      'lease_expires_at',
      'ready_expires_at',
    ]));
    expect(Object.keys(normalizationPermitColumns ?? {})).not.toContain('expires_at');
    expect(Object.keys(privateObjectColumns ?? {})).not.toContain(
      'provider_write_authorized_at',
    );
    expect(Object.keys(privateObjectColumns ?? {})).not.toEqual(
      expect.arrayContaining(['reconcile_until_at', 'reconciled_at']),
    );
    expect(snapshot.enums['public.workshop_image_upload_intent_state']?.values)
      .toEqual(['reserved', 'processing', 'ready', 'attached', 'failed', 'expired']);
    expect(snapshot.enums['public.workshop_private_image_object_state']?.values)
      .toEqual(['planned', 'active', 'pending_delete', 'deleted']);
  });
});
