import { createHash } from 'node:crypto';
import {
  copyFile,
  mkdir,
  readFile,
  writeFile,
} from 'node:fs/promises';
import { resolve } from 'node:path';

import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { z } from 'zod';

import {
  createWorkshopCatalogManifest,
  readWorkshopCatalog,
  summarizeWorkshopCatalog,
  type WorkshopCatalog,
  workshopFunctionSearchPathConfiguration,
} from '../testing/database-catalog';
import { assertRecordedMigrationJournalExactMatch } from './migration-plumbing';
import {
  readWorkshopMigrationPlan,
  workshopMigrationsFolder,
  type WorkshopMigrationPlan,
} from './migration-contract';

const migrationJournalRowSchema = z.object({
  hash: z.string().regex(/^[0-9a-f]{64}$/u),
  createdAt: z.string().regex(/^[1-9][0-9]*$/u),
}).strict();
const migrationJournalDocumentSchema = z.object({
  version: z.string(),
  dialect: z.literal('postgresql'),
  entries: z.array(z.object({
    idx: z.number().int().nonnegative(),
    version: z.string(),
    when: z.number().int().positive().safe(),
    tag: z.string().min(1),
    breakpoints: z.boolean(),
  }).passthrough()).min(2),
}).passthrough();
const functionCatalogRowSchema = z.object({
  configuration: z.string().nullable(),
  security_definer: z.boolean(),
}).passthrough();
const constraintCatalogRowSchema = z.object({
  validated: z.boolean(),
}).passthrough();
const indexCatalogRowSchema = z.object({
  is_ready: z.boolean(),
  is_valid: z.boolean(),
}).passthrough();
const triggerCatalogRowSchema = z.object({
  enabled_state: z.string().min(1),
}).passthrough();

export type FrozenWorkshopMigrationLineage = Readonly<{
  folder: string;
  journalSha256: string;
  plan: WorkshopMigrationPlan;
}>;

export type CurrentLineageCatalogEvidence = Readonly<{
  migrationCount: number;
  firstApplyCount: number;
  secondApplyCount: number;
  journalSha256: string;
  recordedJournalSha256: string;
  catalogSummary: ReturnType<typeof summarizeWorkshopCatalog>;
  catalogManifestSha256: string;
  policy: WorkshopCatalogPolicyEvidence;
}>;

export type WorkshopCatalogPolicyEvidence = Readonly<{
  functionCount: number;
  hardenedInvokerFunctionCount: number;
  validatedConstraintCount: number;
  validReadyIndexCount: number;
  enabledTriggerCount: number;
}>;

type PGliteLineageVerification = Readonly<{
  catalog: WorkshopCatalog;
  evidence: CurrentLineageCatalogEvidence;
}>;

function sha256(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}

function planIdentity(plan: WorkshopMigrationPlan): string {
  return JSON.stringify(plan.map((migration) => ({
    tag: migration.tag,
    folderMillis: migration.folderMillis,
    hash: migration.hash,
    phase: migration.phase,
    statementCount: migration.statements.length,
  })));
}

function assertSamePlan(
  expected: WorkshopMigrationPlan,
  actual: WorkshopMigrationPlan,
  detail: string,
): void {
  if (planIdentity(expected) !== planIdentity(actual)) {
    throw new Error(`Workshop migration lineage changed ${detail}; rerun the verifier`);
  }
}

/**
 * Freezes one internally consistent view of the committed migration lineage,
 * or an explicitly requested prefix used by the historical baseline audit. A
 * concurrent journal or SQL edit fails closed instead of mixing two plans.
 */
export async function freezeWorkshopMigrationLineage(
  destination: string,
  migrationCount?: number,
): Promise<FrozenWorkshopMigrationLineage> {
  const sourcePlanBefore = readWorkshopMigrationPlan();
  const selectedMigrationCount = migrationCount ?? sourcePlanBefore.length;
  if (
    !Number.isSafeInteger(selectedMigrationCount)
    || selectedMigrationCount < 2
    || selectedMigrationCount > sourcePlanBefore.length
  ) {
    throw new Error('Workshop migration lineage prefix is invalid');
  }
  const selectedPlan = sourcePlanBefore.slice(0, selectedMigrationCount);
  const sourceJournalPath = resolve(
    workshopMigrationsFolder,
    'meta/_journal.json',
  );
  const journalBytesBefore = await readFile(sourceJournalPath);

  await mkdir(resolve(destination, 'meta'), { recursive: true });
  const frozenJournalPath = resolve(destination, 'meta/_journal.json');
  if (selectedMigrationCount === sourcePlanBefore.length) {
    await copyFile(sourceJournalPath, frozenJournalPath);
  } else {
    const journal = migrationJournalDocumentSchema.parse(JSON.parse(
      journalBytesBefore.toString('utf8'),
    ) as unknown);
    await writeFile(
      frozenJournalPath,
      `${JSON.stringify({
        ...journal,
        entries: journal.entries.slice(0, selectedMigrationCount),
      }, null, 2)}\n`,
    );
  }
  await Promise.all(selectedPlan.map(({ tag }) => copyFile(
    resolve(workshopMigrationsFolder, `${tag}.sql`),
    resolve(destination, `${tag}.sql`),
  )));

  const frozenPlan = readWorkshopMigrationPlan(destination);
  const sourcePlanAfter = readWorkshopMigrationPlan();
  const journalBytesAfter = await readFile(sourceJournalPath);
  const frozenJournalBytes = await readFile(frozenJournalPath);
  assertSamePlan(selectedPlan, frozenPlan, 'while it was being frozen');
  assertSamePlan(sourcePlanBefore, sourcePlanAfter, 'while it was being read');
  if (sha256(journalBytesBefore) !== sha256(journalBytesAfter)) {
    throw new Error(
      'Workshop migration journal changed while it was being frozen; rerun the verifier',
    );
  }

  return Object.freeze({
    folder: destination,
    journalSha256: sha256(frozenJournalBytes),
    plan: frozenPlan,
  });
}

function decodeCatalogRows<T>(
  rows: readonly string[],
  schema: z.ZodType<T>,
): readonly T[] {
  return rows.map((row) => schema.parse(JSON.parse(row) as unknown));
}

export function verifyWorkshopCatalogPolicy(
  catalog: WorkshopCatalog,
): WorkshopCatalogPolicyEvidence {
  const functions = decodeCatalogRows(
    catalog.functions,
    functionCatalogRowSchema,
  );
  if (functions.length === 0) {
    throw new Error('Workshop current lineage contains no database functions');
  }
  const hardenedInvokerFunctionCount = functions.filter((row) =>
    !row.security_definer
    && row.configuration === workshopFunctionSearchPathConfiguration
  ).length;
  if (hardenedInvokerFunctionCount !== functions.length) {
    throw new Error(
      'Workshop current lineage contains a definer or unhardened function',
    );
  }

  const constraints = decodeCatalogRows(
    catalog.constraints,
    constraintCatalogRowSchema,
  );
  const validatedConstraintCount = constraints.filter(
    ({ validated }) => validated,
  ).length;
  if (validatedConstraintCount !== constraints.length) {
    throw new Error('Workshop current lineage contains an unvalidated constraint');
  }

  const indexes = decodeCatalogRows(catalog.indexes, indexCatalogRowSchema);
  const validReadyIndexCount = indexes.filter(
    ({ is_ready: isReady, is_valid: isValid }) => isReady && isValid,
  ).length;
  if (validReadyIndexCount !== indexes.length) {
    throw new Error('Workshop current lineage contains an invalid or unready index');
  }

  const triggers = decodeCatalogRows(catalog.triggers, triggerCatalogRowSchema);
  const enabledTriggerCount = triggers.filter(
    ({ enabled_state: enabledState }) => enabledState !== 'D',
  ).length;
  if (enabledTriggerCount !== triggers.length) {
    throw new Error('Workshop current lineage contains a disabled trigger');
  }

  return Object.freeze({
    functionCount: functions.length,
    hardenedInvokerFunctionCount,
    validatedConstraintCount,
    validReadyIndexCount,
    enabledTriggerCount,
  });
}

async function readRecordedJournal(
  database: PGlite,
): Promise<readonly z.infer<typeof migrationJournalRowSchema>[]> {
  const result = await database.query<{
    hash: string;
    createdAt: string;
  }>(`
    select hash, created_at::text as "createdAt"
    from drizzle.__workshop_migrations
    order by created_at, id
  `);
  return result.rows.map((row) => migrationJournalRowSchema.parse(row));
}

function verifyRecordedJournal(
  plan: WorkshopMigrationPlan,
  rows: readonly z.infer<typeof migrationJournalRowSchema>[],
): void {
  assertRecordedMigrationJournalExactMatch(
    rows.map(({ hash, createdAt }) => ({ hash, createdAt })),
    plan.map((migration) => ({
      hash: migration.hash,
      createdAt: String(migration.folderMillis),
    })),
    'Workshop current-lineage migration journal is not an exact plan match',
  );
}

export async function verifyPGliteCurrentLineage(
  lineage: FrozenWorkshopMigrationLineage,
): Promise<PGliteLineageVerification> {
  const database = new PGlite();
  const migrationOptions = {
    migrationsFolder: lineage.folder,
    migrationsSchema: 'drizzle',
    migrationsTable: '__workshop_migrations',
  } as const;

  try {
    await migrate(drizzle(database), migrationOptions);
    const firstJournal = await readRecordedJournal(database);
    verifyRecordedJournal(lineage.plan, firstJournal);

    await migrate(drizzle(database), migrationOptions);
    const secondJournal = await readRecordedJournal(database);
    verifyRecordedJournal(lineage.plan, secondJournal);
    if (secondJournal.length !== firstJournal.length) {
      throw new Error('Workshop current-lineage second apply was not a no-op');
    }

    const catalog = await readWorkshopCatalog(database);
    const catalogManifest = createWorkshopCatalogManifest(catalog);
    const policy = verifyWorkshopCatalogPolicy(catalog);
    return Object.freeze({
      catalog,
      evidence: Object.freeze({
        migrationCount: lineage.plan.length,
        firstApplyCount: firstJournal.length,
        secondApplyCount: secondJournal.length - firstJournal.length,
        journalSha256: lineage.journalSha256,
        recordedJournalSha256: sha256(
          firstJournal.map((row) => JSON.stringify(row)).join('\n'),
        ),
        catalogSummary: summarizeWorkshopCatalog(catalog),
        catalogManifestSha256: sha256(JSON.stringify(catalogManifest)),
        policy,
      }),
    });
  } finally {
    await database.close();
  }
}
