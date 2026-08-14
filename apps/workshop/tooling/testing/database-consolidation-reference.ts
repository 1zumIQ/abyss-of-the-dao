import { readFile } from 'node:fs/promises';

import { z } from 'zod';

import { workshopCatalogCategories } from './database-catalog';

const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/u);
const catalogCategorySchema = z.enum(workshopCatalogCategories);
const catalogSummaryEntrySchema = z.object({
  count: z.number().int().nonnegative(),
  sha256: sha256Schema,
}).strict();
const catalogSummarySchema = z.object(Object.fromEntries(
  workshopCatalogCategories.map((category) => [
    category,
    catalogSummaryEntrySchema,
  ]),
) as Record<(typeof workshopCatalogCategories)[number], typeof catalogSummaryEntrySchema>)
  .strict();
const catalogManifestEntrySchema = z.object({
  key: z.string().min(1),
  sha256: sha256Schema,
}).strict();
const catalogDifferenceSchema = z.object({
  category: catalogCategorySchema,
  key: z.string().min(1),
  kind: z.enum(['added', 'removed', 'changed']),
  referenceSha256: sha256Schema.optional(),
  candidateSha256: sha256Schema.optional(),
}).strict().superRefine((difference, context) => {
  const hasReference = difference.referenceSha256 !== undefined;
  const hasCandidate = difference.candidateSha256 !== undefined;
  const valid = difference.kind === 'added'
    ? !hasReference && hasCandidate
    : difference.kind === 'removed'
      ? hasReference && !hasCandidate
      : hasReference && hasCandidate;
  if (!valid) {
    context.addIssue({
      code: 'custom',
      message: 'Catalog difference hashes do not match its kind',
    });
  }
});
const sourceSchema = z.object({
  commit: z.string().regex(/^[0-9a-f]{40}$/u),
  migrationsTreeOid: z.string().regex(/^[0-9a-f]{40}$/u),
  sqlFileCount: z.number().int().positive(),
  journal: z.object({
    path: z.string().min(1),
    entryCount: z.number().int().positive(),
    sha256: sha256Schema,
  }).strict(),
  waterline: z.object({
    path: z.string().min(1),
    sha256: sha256Schema,
  }).strict(),
  catalogSummary: catalogSummarySchema,
  catalogManifestSha256: sha256Schema,
}).strict();
const retainedTriggerSchema = catalogManifestEntrySchema.extend({
  tableName: z.string().regex(/^workshop_/u),
  triggerName: z.string().regex(/^workshop_/u),
  callsFunction: z.string().regex(/^workshop_/u),
  owningInvariant: z.string().min(1),
}).strict();

export const workshopConsolidationReferenceSchema = z.object({
  contractVersion: z.literal(1),
  review: z.object({
    basis: z.literal(
      'docs/decisions/2026-08-13-workshop-database-consolidation-rebaseline.md',
    ),
    scope: z.literal(
      'every source-to-target Workshop catalog object difference',
    ),
    status: z.literal('reviewed'),
  }).strict(),
  source: sourceSchema,
  generator: z.object({
    contract: z.literal('workshop-catalog-consolidation-v1'),
    sourcePath: z.string().min(1),
    sourceSha256: sha256Schema,
    serialization: z.string().min(1),
  }).strict(),
  runtime: z.object({
    pglite: z.string().min(1),
    drizzleOrm: z.string().min(1),
    embeddedPostgres: z.string().min(1),
  }).strict(),
  target: z.object({
    migrationCount: z.literal(2),
    migrations: z.tuple([
      z.object({
        tag: z.literal('20260813170247_workshop_database_baseline'),
        sha256: sha256Schema,
      }).strict(),
      z.object({
        tag: z.literal('20260813170249_workshop_database_integrity'),
        sha256: sha256Schema,
      }).strict(),
    ]),
    journalSha256: sha256Schema,
    catalogSummary: catalogSummarySchema,
    catalogManifestSha256: sha256Schema,
    columns: z.array(catalogManifestEntrySchema),
    retainedTriggers: z.array(retainedTriggerSchema),
  }).strict(),
  reviewedDifferences: z.object({
    count: z.number().int().positive(),
    sha256: sha256Schema,
    entries: z.array(catalogDifferenceSchema),
  }).strict(),
}).strict();

export type WorkshopConsolidationReference = z.infer<
  typeof workshopConsolidationReferenceSchema
>;

export const workshopConsolidationReferenceUrl = new URL(
  './database-consolidation-reference.json',
  import.meta.url,
);

export async function readWorkshopConsolidationReference(): Promise<
  WorkshopConsolidationReference
> {
  const serialized = await readFile(workshopConsolidationReferenceUrl, 'utf8');
  return workshopConsolidationReferenceSchema.parse(
    JSON.parse(serialized) as unknown,
  );
}
