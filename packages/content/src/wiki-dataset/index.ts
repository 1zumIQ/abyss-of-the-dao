import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { managedImageSchema } from '@daoyuan/content/images';

/**
 * Wiki Dataset contract: the only interface between the publishing Workshop
 * and the reading Wiki. Every resource is a versioned Envelope stored in
 * Workers KV; immutable resources are addressed by the SHA-256 of their
 * canonical JSON. See docs/architecture/wiki-datasets-and-workshop-publishing.md.
 */

export const WIKI_DATASET_SCHEMA_VERSION = 1 as const;

/** Lowercase hex SHA-256 of a resource's canonical Envelope JSON. */
export const wikiResourceRevisionSchema = z.string().regex(/^[a-f0-9]{64}$/u);
export type WikiResourceRevision = z.infer<typeof wikiResourceRevisionSchema>;

const WIKI_SEARCH_SCOPE_PATTERN = /^[a-z][a-z0-9-]{0,31}$/u;

/** Logical KV key layout. Only `current` is mutable. */
export const wikiDatasetKeys = Object.freeze({
  prefix: 'wiki:',
  current: 'wiki:current',
  catalog: (revision: WikiResourceRevision) => `wiki:catalog:${revision}`,
  dataset: (revision: WikiResourceRevision) => `wiki:dataset:${revision}`,
  entry: (revision: WikiResourceRevision) => `wiki:entry:${revision}`,
  search: (revision: WikiResourceRevision, scope: string) => `wiki:search:${revision}:${scope}`,
});

export type WikiDatasetKeyKind = 'catalog' | 'dataset' | 'entry' | 'search';

const WIKI_IMMUTABLE_KEY_PATTERN =
  /^wiki:(?:(catalog|dataset|entry):([a-f0-9]{64})|(search):([a-f0-9]{64}):([a-z][a-z0-9-]{0,31}))$/u;

/** The kind and revision of an immutable resource key; null for any other key. */
export function parseWikiDatasetKey(key: string): Readonly<{
  kind: WikiDatasetKeyKind;
  revision: WikiResourceRevision;
}> | null {
  const match = WIKI_IMMUTABLE_KEY_PATTERN.exec(key);
  if (match === null) return null;
  const kind = (match[1] ?? match[3]) as WikiDatasetKeyKind;
  const revision = match[2] ?? match[4];
  return revision === undefined ? null : { kind, revision };
}

/** Write time carried as KV key metadata; retention reads it from key listings. */
export const wikiDatasetKeyMetadataSchema = z.object({
  writtenAt: z.iso.datetime(),
});
export type WikiDatasetKeyMetadata = z.infer<typeof wikiDatasetKeyMetadataSchema>;

export const wikiDatasetSourceKindSchema = z.enum(['builtin', 'workshop']);
export type WikiDatasetSourceKind = z.infer<typeof wikiDatasetSourceKindSchema>;

export const wikiDatasetIdSchema = z.string().regex(/^(?:builtin|workshop):\S{1,200}$/u);
export type WikiDatasetId = z.infer<typeof wikiDatasetIdSchema>;

export const wikiEntryIdSchema = z.union([
  z.string().regex(/^wiki:[1-9][0-9]{0,8}$/u),
  z.string().regex(/^workshop:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u),
]);
export type WikiEntryId = z.infer<typeof wikiEntryIdSchema>;

/** Content references always name their Dataset: numeric IDs repeat across builtin Datasets. */
export const wikiEntryReferenceSchema = z.object({
  datasetId: wikiDatasetIdSchema,
  id: wikiEntryIdSchema,
});
export type WikiEntryReference = z.infer<typeof wikiEntryReferenceSchema>;

export function builtinWikiDatasetId(versionKey: string): WikiDatasetId {
  return wikiDatasetIdSchema.parse(`builtin:${versionKey}`);
}

export function workshopWikiDatasetId(packageId: string): WikiDatasetId {
  return wikiDatasetIdSchema.parse(`workshop:${packageId}`);
}

export function workshopWikiEntryId(entryId: string): WikiEntryId {
  return wikiEntryIdSchema.parse(`workshop:${entryId}`);
}

export const wikiEntryKindSchema = z.enum(['character', 'lore']);
export type WikiEntryKind = z.infer<typeof wikiEntryKindSchema>;

export const wikiEntrySourceSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('builtin'),
    version: z.string().min(1),
    gitRevision: z.string().regex(/^[a-f0-9]{40}$/u),
  }),
  z.object({
    kind: z.literal('workshop'),
    releaseId: z.uuid(),
    entryId: z.uuid(),
  }),
]);
export type WikiEntrySource = z.infer<typeof wikiEntrySourceSchema>;

const wikiEntryTextListSchema = z.array(z.string().min(1)).refine(
  (values) => new Set(values).size === values.length,
  'Entry text lists must be unique',
);

const wikiEntryCommonShape = {
  id: wikiEntryIdSchema,
  title: z.string().min(1),
  aliases: wikiEntryTextListSchema,
  keywords: wikiEntryTextListSchema,
  summary: z.string(),
  /** Markdown body in the authored language. */
  body: z.string(),
  images: z.array(managedImageSchema),
  /** The entry's own source first, then related entries used as substantive evidence. */
  sources: z.array(wikiEntrySourceSchema).min(1),
};

export const wikiEntryDocumentDataSchema = z.discriminatedUnion('kind', [
  z.object({
    ...wikiEntryCommonShape,
    kind: z.literal('character'),
    /** Open facet names and values taken from the content; filters derive from them. */
    facets: z.record(z.string().min(1), z.string().min(1)),
  }),
  z.object({
    ...wikiEntryCommonShape,
    kind: z.literal('lore'),
    category: z.string().min(1),
  }),
]);
export type WikiEntryDocument = z.infer<typeof wikiEntryDocumentDataSchema>;

/** `wiki:entry:<revision>` and the document held by an editorial revision row. */
export const wikiEntryDocumentCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WIKI_DATASET_SCHEMA_VERSION,
  dataSchema: wikiEntryDocumentDataSchema,
});

export const wikiDatasetEntrySummarySchema = z.object({
  id: wikiEntryIdSchema,
  kind: wikiEntryKindSchema,
  title: z.string().min(1),
  aliases: wikiEntryTextListSchema,
  /** Lore category; absent for characters. */
  category: z.string().min(1).optional(),
  document: wikiResourceRevisionSchema,
  /** The entry's own source, which may trail the Dataset's newest release. */
  source: wikiEntrySourceSchema,
});
export type WikiDatasetEntrySummary = z.infer<typeof wikiDatasetEntrySummarySchema>;

export const wikiDatasetSearchReferenceSchema = z.object({
  scope: z.string().regex(WIKI_SEARCH_SCOPE_PATTERN),
  resource: wikiResourceRevisionSchema,
});
export type WikiDatasetSearchReference = z.infer<typeof wikiDatasetSearchReferenceSchema>;

export const wikiDatasetPresentationSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('builtin'),
    /** Registered game version key; Wiki lists the Dataset only when it registers this key. */
    version: z.string().min(1),
  }),
  z.object({
    kind: z.literal('workshop'),
    packageId: z.string().min(1),
    title: z.string().min(1),
  }),
]);
export type WikiDatasetPresentation = z.infer<typeof wikiDatasetPresentationSchema>;

export const wikiDatasetManifestDataSchema = z.object({
  datasetId: wikiDatasetIdSchema,
  presentation: wikiDatasetPresentationSchema,
  entries: z.array(wikiDatasetEntrySummarySchema),
  search: z.array(wikiDatasetSearchReferenceSchema),
}).superRefine((manifest, context) => {
  const ids = new Set<string>();
  manifest.entries.forEach((entry, index) => {
    if (ids.has(entry.id)) {
      context.addIssue({
        code: 'custom',
        path: ['entries', index, 'id'],
        message: 'Dataset entry IDs must be unique',
      });
    }
    ids.add(entry.id);
  });
});
export type WikiDatasetManifest = z.infer<typeof wikiDatasetManifestDataSchema>;

/** `wiki:dataset:<revision>`. */
export const wikiDatasetManifestCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WIKI_DATASET_SCHEMA_VERSION,
  dataSchema: wikiDatasetManifestDataSchema,
});

export const wikiCatalogDatasetSchema = z.object({
  datasetId: wikiDatasetIdSchema,
  source: wikiDatasetSourceKindSchema,
  manifest: wikiResourceRevisionSchema,
});
export type WikiCatalogDataset = z.infer<typeof wikiCatalogDatasetSchema>;

export const wikiCatalogDataSchema = z.object({
  /** Canonical hash of the selections this catalog projects. */
  fingerprint: wikiResourceRevisionSchema,
  datasets: z.array(wikiCatalogDatasetSchema),
}).superRefine((catalog, context) => {
  const ids = new Set<string>();
  catalog.datasets.forEach((dataset, index) => {
    if (ids.has(dataset.datasetId)) {
      context.addIssue({
        code: 'custom',
        path: ['datasets', index, 'datasetId'],
        message: 'Catalog Dataset IDs must be unique',
      });
    }
    ids.add(dataset.datasetId);
  });
});
export type WikiCatalog = z.infer<typeof wikiCatalogDataSchema>;

/** `wiki:catalog:<revision>`. */
export const wikiCatalogCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WIKI_DATASET_SCHEMA_VERSION,
  dataSchema: wikiCatalogDataSchema,
});

/** `wiki:current`: the one mutable key, written only by the publication Workflow. */
export const wikiCurrentPointerCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WIKI_DATASET_SCHEMA_VERSION,
  dataSchema: z.object({ catalog: wikiResourceRevisionSchema }),
});
