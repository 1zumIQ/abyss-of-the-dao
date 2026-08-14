import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdtemp,
  readFile,
  readdir,
  rm,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { z } from 'zod';

import {
  assertCatalogReaderProvenance,
  assertCatalogRuntimeProvenance,
  assertEmbeddedPostgresVersion,
  readCatalogRuntimeProvenance,
} from '../testing/catalog-runtime-provenance';
import {
  compareWorkshopCatalogManifests,
  createWorkshopCatalogManifest,
  readWorkshopCatalog,
  summarizeWorkshopCatalog,
  type WorkshopCatalog,
  type WorkshopCatalogManifest,
} from '../testing/database-catalog';
import {
  readWorkshopConsolidationReference,
  type WorkshopConsolidationReference,
} from '../testing/database-consolidation-reference';
import {
  freezeWorkshopMigrationLineage,
  verifyPGliteCurrentLineage,
  verifyWorkshopCatalogPolicy,
} from './current-lineage-verifier';

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(scriptDirectory, '../../../..');
const execFileAsync = promisify(execFile);

const journalSchema = z.object({
  entries: z.array(z.object({
    idx: z.number().int().nonnegative(),
    tag: z.string().min(1),
  }).passthrough()),
}).passthrough();
const countRowSchema = z.object({ count: z.number().int().nonnegative() });
const triggerRowSchema = z.object({
  table_name: z.string().min(1),
  trigger_name: z.string().min(1),
  definition: z.string().min(1),
}).passthrough();
const serverVersionRowSchema = z.object({ server_version: z.string() });

function sha256(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}

function assertJsonEqual(
  actual: unknown,
  expected: unknown,
  message: string,
): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(message);
  }
}

async function extractPinnedSource(
  temporaryDirectory: string,
  reference: WorkshopConsolidationReference,
): Promise<string> {
  const tree = await execFileAsync(
    'git',
    ['rev-parse', `${reference.source.commit}:apps/workshop/drizzle`],
    { cwd: repositoryRoot },
  );
  if (tree.stdout.trim() !== reference.source.migrationsTreeOid) {
    throw new Error('Pinned consolidation source tree differs from its reference');
  }

  const archivePath = resolve(temporaryDirectory, 'source-lineage.tar');
  await execFileAsync('git', [
    'archive',
    '--format=tar',
    `--output=${archivePath}`,
    reference.source.commit,
    'apps/workshop/drizzle',
  ], { cwd: repositoryRoot });
  await execFileAsync('tar', ['-xf', archivePath, '-C', temporaryDirectory]);

  const migrationsFolder = resolve(
    temporaryDirectory,
    'apps/workshop/drizzle',
  );
  const sqlFileCount = (await readdir(migrationsFolder)).filter(
    (name) => name.endsWith('.sql'),
  ).length;
  if (sqlFileCount !== reference.source.sqlFileCount) {
    throw new Error(
      `Pinned consolidation source has ${sqlFileCount} SQL files; expected ${
        reference.source.sqlFileCount
      }`,
    );
  }

  const journalBytes = await readFile(resolve(
    temporaryDirectory,
    reference.source.journal.path,
  ));
  if (sha256(journalBytes) !== reference.source.journal.sha256) {
    throw new Error('Pinned consolidation source journal hash differs');
  }
  const journal = journalSchema.parse(
    JSON.parse(journalBytes.toString('utf8')) as unknown,
  );
  if (journal.entries.length !== reference.source.journal.entryCount) {
    throw new Error('Pinned consolidation source journal count differs');
  }
  journal.entries.forEach((entry, index) => {
    if (entry.idx !== index) {
      throw new Error(`Pinned source journal index differs at ${entry.tag}`);
    }
  });

  const waterlineBytes = await readFile(resolve(
    temporaryDirectory,
    reference.source.waterline.path,
  ));
  if (sha256(waterlineBytes) !== reference.source.waterline.sha256) {
    throw new Error('Pinned consolidation source waterline hash differs');
  }
  return migrationsFolder;
}

async function applyPGliteLineage(
  migrationsFolder: string,
  expectedEmbeddedPostgres: string,
): Promise<Readonly<{
  catalog: WorkshopCatalog;
  firstApplyCount: number;
  secondApplyCount: number;
}>> {
  const database = new PGlite();
  const migrationOptions = {
    migrationsFolder,
    migrationsSchema: 'drizzle',
    migrationsTable: '__workshop_migrations',
  } as const;
  try {
    await migrate(drizzle(database), migrationOptions);
    const firstCount = countRowSchema.parse((await database.query(`
      select count(*)::int as count from drizzle.__workshop_migrations
    `)).rows[0]).count;
    await migrate(drizzle(database), migrationOptions);
    const secondCount = countRowSchema.parse((await database.query(`
      select count(*)::int as count from drizzle.__workshop_migrations
    `)).rows[0]).count;
    if (secondCount !== firstCount) {
      throw new Error('Pinned source second migration apply was not a no-op');
    }
    const serverVersion = serverVersionRowSchema.parse(
      (await database.query('SHOW server_version')).rows[0],
    ).server_version;
    assertEmbeddedPostgresVersion(serverVersion, expectedEmbeddedPostgres);
    return {
      catalog: await readWorkshopCatalog(database),
      firstApplyCount: firstCount,
      secondApplyCount: secondCount - firstCount,
    };
  } finally {
    await database.close();
  }
}

function verifyTargetColumnsAndTriggers(
  catalog: WorkshopCatalog,
  manifest: WorkshopCatalogManifest,
  reference: WorkshopConsolidationReference,
): void {
  assertJsonEqual(
    manifest.columns,
    reference.target.columns,
    'Target column-level catalog manifest differs from its reference',
  );

  const triggerManifest = new Map(
    manifest.triggers.map((entry) => [entry.key, entry.sha256]),
  );
  const functionNames = new Set(manifest.functions.map(({ key }) => {
    const parsed = z.tuple([z.string(), z.string()]).parse(
      JSON.parse(key) as unknown,
    );
    return parsed[0];
  }));
  const actualCalls = catalog.triggers.map((canonicalRow) => {
    const row = triggerRowSchema.parse(JSON.parse(canonicalRow) as unknown);
    const key = JSON.stringify([row.table_name, row.trigger_name]);
    const callsFunction = /EXECUTE FUNCTION ([^(]+)\(\)$/u
      .exec(row.definition)?.[1];
    if (!callsFunction || !functionNames.has(callsFunction)) {
      throw new Error(`Target trigger has an invalid call relation: ${key}`);
    }
    const triggerSha256 = triggerManifest.get(key);
    if (!triggerSha256) {
      throw new Error(`Target trigger is absent from its manifest: ${key}`);
    }
    return {
      key,
      sha256: triggerSha256,
      tableName: row.table_name,
      triggerName: row.trigger_name,
      callsFunction,
    };
  });
  const expectedCalls = reference.target.retainedTriggers.map((trigger) => ({
    key: trigger.key,
    sha256: trigger.sha256,
    tableName: trigger.tableName,
    triggerName: trigger.triggerName,
    callsFunction: trigger.callsFunction,
  }));
  assertJsonEqual(
    actualCalls,
    expectedCalls,
    'Retained trigger manifest or call relation differs from its reference',
  );
}

async function main(): Promise<void> {
  if (process.argv.length !== 2) {
    throw new Error('Usage: pnpm db:verify-rebaseline');
  }
  const reference = await readWorkshopConsolidationReference();
  await assertCatalogReaderProvenance(
    resolve(repositoryRoot, reference.generator.sourcePath),
    reference.generator.sourceSha256,
  );
  assertCatalogRuntimeProvenance(
    await readCatalogRuntimeProvenance(),
    reference.runtime,
  );

  const temporaryDirectory = await mkdtemp(
    join(tmpdir(), 'daoyuan-workshop-consolidation-'),
  );
  try {
    const sourceFolder = await extractPinnedSource(
      temporaryDirectory,
      reference,
    );
    const source = await applyPGliteLineage(
      sourceFolder,
      reference.runtime.embeddedPostgres,
    );
    if (source.firstApplyCount !== reference.source.journal.entryCount) {
      throw new Error('Pinned source apply count differs from its reference');
    }

    const targetLineage = await freezeWorkshopMigrationLineage(resolve(
      temporaryDirectory,
      'target-lineage',
    ));
    if (targetLineage.journalSha256 !== reference.target.journalSha256) {
      throw new Error('Target migration journal differs from its reference');
    }
    const targetPlan = targetLineage.plan.map(({ tag, hash }) => ({
      tag,
      sha256: hash,
    }));
    assertJsonEqual(
      targetPlan,
      reference.target.migrations,
      'Target migration pair differs from its reference',
    );
    const target = await verifyPGliteCurrentLineage(targetLineage);

    const sourceManifest = createWorkshopCatalogManifest(source.catalog);
    const targetManifest = createWorkshopCatalogManifest(target.catalog);
    const sourceSummary = summarizeWorkshopCatalog(source.catalog);
    const targetSummary = summarizeWorkshopCatalog(target.catalog);
    assertJsonEqual(
      sourceSummary,
      reference.source.catalogSummary,
      'Pinned source catalog summary differs from its reference',
    );
    if (sha256(JSON.stringify(sourceManifest))
        !== reference.source.catalogManifestSha256) {
      throw new Error('Pinned source catalog manifest differs from its reference');
    }
    assertJsonEqual(
      targetSummary,
      reference.target.catalogSummary,
      'Target catalog summary differs from its reference',
    );
    if (targetSummary.tables.count !== 42) {
      throw new Error(`Target catalog has ${targetSummary.tables.count} tables; expected 42`);
    }
    if (sha256(JSON.stringify(targetManifest))
        !== reference.target.catalogManifestSha256) {
      throw new Error('Target catalog manifest differs from its reference');
    }
    verifyTargetColumnsAndTriggers(
      target.catalog,
      targetManifest,
      reference,
    );

    const differences = compareWorkshopCatalogManifests(
      sourceManifest,
      targetManifest,
    );
    if (differences.length !== reference.reviewedDifferences.count) {
      throw new Error('Consolidation difference count differs from its review');
    }
    if (sha256(JSON.stringify(differences))
        !== reference.reviewedDifferences.sha256) {
      throw new Error('Consolidation difference manifest hash differs from its review');
    }
    assertJsonEqual(
      differences,
      reference.reviewedDifferences.entries,
      'Consolidation has an unreviewed source-to-target catalog difference',
    );

    const policy = verifyWorkshopCatalogPolicy(target.catalog);
    process.stdout.write(`${JSON.stringify({
      contractVersion: reference.contractVersion,
      source: {
        ...reference.source,
        firstApplyCount: source.firstApplyCount,
        secondApplyCount: source.secondApplyCount,
      },
      target: {
        migrations: reference.target.migrations,
        firstApplyCount: target.evidence.firstApplyCount,
        secondApplyCount: target.evidence.secondApplyCount,
        catalogSummary: targetSummary,
        catalogManifestSha256: reference.target.catalogManifestSha256,
        columnManifestCount: reference.target.columns.length,
        retainedTriggerCount: reference.target.retainedTriggers.length,
        policy,
      },
      reviewedDifferenceCount: differences.length,
      reviewedDifferenceManifestSha256: reference.reviewedDifferences.sha256,
      ownershipAclAndDefaultPrivilegesCovered: true,
      equivalentToReviewedConsolidationTarget: true,
    }, null, 2)}\n`);
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Workshop consolidation verification failed: ${message}\n`);
  process.exitCode = 1;
});
