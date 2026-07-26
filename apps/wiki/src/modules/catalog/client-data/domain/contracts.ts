import {
  PUBLISHED_VERSION_KEYS,
  type VersionKey,
} from '@daoyuan/catalog/versioning';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const LORE_SEARCH_INDEX_SCHEMA_VERSION = 1 as const;
export const GALLERY_SEARCH_INDEX_SCHEMA_VERSION = 1 as const;
export const FORTUNE_DESCRIPTIONS_SCHEMA_VERSION = 1 as const;
export const WIKI_CATALOG_PROJECTION_REVISION_HEADER =
  'X-Daoyuan-Catalog-Revision';
export const WIKI_CATALOG_RESPONSE_MAX_BYTES = 2 * 1_024 * 1_024;

const publishedVersionSchema = z.enum(PUBLISHED_VERSION_KEYS);
const canonicalIsoTimestampSchema = z.string().refine((value) => {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value;
}, { message: 'Expected a canonical ISO timestamp' });
const catalogRecordIdSchema = z.number().int().safe().nonnegative();
const CATALOG_PROJECTION_MAX_RECORDS = 4_096;
const CATALOG_PROJECTION_MAX_TEXT_LENGTH = 64 * 1_024;
const CATALOG_PROJECTION_MAX_TOTAL_TEXT_LENGTH = 512 * 1_024;

function addUniqueIdIssues(
  entries: readonly Readonly<{ id: number }>[],
  path: string,
  context: z.RefinementCtx,
): void {
  const ids = new Set<number>();
  for (const [index, entry] of entries.entries()) {
    if (ids.has(entry.id)) {
      context.addIssue({
        code: 'custom',
        path: [path, index, 'id'],
        message: 'Catalog projection ids must be unique',
      });
    }
    ids.add(entry.id);
  }
}

function addTotalTextLengthIssue(
  values: readonly string[],
  path: string,
  context: z.RefinementCtx,
): void {
  const totalLength = values.reduce(
    (length, value) => length + value.length,
    0,
  );
  if (totalLength > CATALOG_PROJECTION_MAX_TOTAL_TEXT_LENGTH) {
    context.addIssue({
      code: 'custom',
      path: [path],
      message: 'Catalog projection text budget exceeded',
    });
  }
}

const catalogSearchIndexEntrySchema = z.object({
  id: catalogRecordIdSchema,
  searchText: z.string().max(CATALOG_PROJECTION_MAX_TEXT_LENGTH),
});
const catalogSearchIndexDataSchema = z.object({
  sourceVersion: publishedVersionSchema,
  generatedAt: canonicalIsoTimestampSchema,
  entries: z.array(catalogSearchIndexEntrySchema).max(
    CATALOG_PROJECTION_MAX_RECORDS,
  ),
}).superRefine((value, context) => {
  addUniqueIdIssues(value.entries, 'entries', context);
  addTotalTextLengthIssue(
    value.entries.map((entry) => entry.searchText),
    'entries',
    context,
  );
});
const loreSearchIndexEnvelopeSchema = createEnvelopeSchema(
  LORE_SEARCH_INDEX_SCHEMA_VERSION,
  catalogSearchIndexDataSchema,
);

export const loreSearchIndexCodec = createVersionedEnvelopeCodec({
  schemaVersion: LORE_SEARCH_INDEX_SCHEMA_VERSION,
  dataSchema: catalogSearchIndexDataSchema,
  persistedSchema: loreSearchIndexEnvelopeSchema,
  migrate: (persisted) => persisted.data,
});

const gallerySearchIndexEnvelopeSchema = createEnvelopeSchema(
  GALLERY_SEARCH_INDEX_SCHEMA_VERSION,
  catalogSearchIndexDataSchema,
);

export const gallerySearchIndexCodec = createVersionedEnvelopeCodec({
  schemaVersion: GALLERY_SEARCH_INDEX_SCHEMA_VERSION,
  dataSchema: catalogSearchIndexDataSchema,
  persistedSchema: gallerySearchIndexEnvelopeSchema,
  migrate: (persisted) => persisted.data,
});

const fortuneDescriptionEntrySchema = z.object({
  id: catalogRecordIdSchema,
  description: z.string().max(CATALOG_PROJECTION_MAX_TEXT_LENGTH),
});
const fortuneDescriptionsDataSchema = z.object({
  sourceVersion: publishedVersionSchema,
  generatedAt: canonicalIsoTimestampSchema,
  descriptions: z.array(fortuneDescriptionEntrySchema).max(
    CATALOG_PROJECTION_MAX_RECORDS,
  ),
}).superRefine((value, context) => {
  addUniqueIdIssues(value.descriptions, 'descriptions', context);
  addTotalTextLengthIssue(
    value.descriptions.map((entry) => entry.description),
    'descriptions',
    context,
  );
});
const fortuneDescriptionsEnvelopeSchema = createEnvelopeSchema(
  FORTUNE_DESCRIPTIONS_SCHEMA_VERSION,
  fortuneDescriptionsDataSchema,
);

export const fortuneDescriptionsCodec = createVersionedEnvelopeCodec({
  schemaVersion: FORTUNE_DESCRIPTIONS_SCHEMA_VERSION,
  dataSchema: fortuneDescriptionsDataSchema,
  persistedSchema: fortuneDescriptionsEnvelopeSchema,
  migrate: (persisted) => persisted.data,
});

export type LoreSearchIndexEntry = z.infer<typeof catalogSearchIndexEntrySchema>;
export type LoreSearchIndexData = z.infer<typeof catalogSearchIndexDataSchema>;
export type GallerySearchIndexEntry = z.infer<typeof catalogSearchIndexEntrySchema>;
export type GallerySearchIndexData = z.infer<typeof catalogSearchIndexDataSchema>;
export type FortuneDescriptionEntry = z.infer<typeof fortuneDescriptionEntrySchema>;
export type FortuneDescriptionsData = z.infer<typeof fortuneDescriptionsDataSchema>;

function revisionQuery(revision: string): string {
  return `revision=${encodeURIComponent(revision)}`;
}

export function loreSearchIndexPath(
  version: VersionKey,
  revision: string,
): string {
  return `/api/v1/catalog/${version}/lore/search-index?${revisionQuery(revision)}`;
}

export function gallerySearchIndexPath(
  version: VersionKey,
  revision: string,
): string {
  return `/api/v1/catalog/${version}/characters/search-index?${revisionQuery(revision)}`;
}

export function fortuneDescriptionsPath(
  version: VersionKey,
  revision: string,
): string {
  return `/api/v1/catalog/${version}/fortunes/descriptions?${revisionQuery(revision)}`;
}
