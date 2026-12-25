import * as z from 'zod';

import {
  BUILTIN_WIKI_DATASET_ID_PREFIX,
  BUILTIN_WIKI_ENTRY_ID_PREFIX,
  WORKSHOP_WIKI_ENTRY_ID_PATTERN,
  WORKSHOP_WIKI_ID_PREFIX,
} from '@daoyuan/content/workshop-identity';

/**
 * Wiki content identity: the Dataset, entry and search scope names of the
 * Dataset contract. This module carries no document schema, so browser code
 * can import it alone.
 * See docs/architecture/wiki-datasets-and-workshop-publishing.md, "IDs, routes
 * and applause compatibility".
 */

export const wikiDatasetIdSchema = z.string().regex(
  new RegExp(`^(?:${BUILTIN_WIKI_DATASET_ID_PREFIX}|${WORKSHOP_WIKI_ID_PREFIX})\\S{1,200}$`, 'u'),
);
export type WikiDatasetId = z.infer<typeof wikiDatasetIdSchema>;

const BUILTIN_ENTRY_ID_PATTERN = new RegExp(`^${BUILTIN_WIKI_ENTRY_ID_PREFIX}(0|[1-9][0-9]{0,8})$`, 'u');

export const wikiEntryIdSchema = z.union([
  // Builtin Lore numbering starts at 0.
  z.string().regex(BUILTIN_ENTRY_ID_PATTERN),
  z.string().regex(WORKSHOP_WIKI_ENTRY_ID_PATTERN),
]);
export type WikiEntryId = z.infer<typeof wikiEntryIdSchema>;

/**
 * The kinds of Wiki entry, in the order lists, sitemaps and schemas name
 * them. Every other statement of the vocabulary derives from this one.
 */
export const WIKI_ENTRY_KINDS = ['character', 'lore'] as const;
export type WikiEntryKind = typeof WIKI_ENTRY_KINDS[number];
export const wikiEntryKindSchema = z.enum(WIKI_ENTRY_KINDS);

/** The longest search scope name a catalog key admits. */
export const WIKI_SEARCH_SCOPE_MAX_LENGTH = 32;
/** Pattern source of a search scope name. */
export const WIKI_SEARCH_SCOPE_SOURCE = `[a-z][a-z0-9-]{0,${WIKI_SEARCH_SCOPE_MAX_LENGTH - 1}}`;

/** Content references always name their Dataset: numeric IDs repeat across builtin Datasets. */
export const wikiEntryReferenceSchema = z.object({
  datasetId: wikiDatasetIdSchema,
  id: wikiEntryIdSchema,
});
export type WikiEntryReference = z.infer<typeof wikiEntryReferenceSchema>;

export function builtinWikiDatasetId(versionKey: string): WikiDatasetId {
  return wikiDatasetIdSchema.parse(`${BUILTIN_WIKI_DATASET_ID_PREFIX}${versionKey}`);
}

export function workshopWikiDatasetId(packageId: string): WikiDatasetId {
  return wikiDatasetIdSchema.parse(`${WORKSHOP_WIKI_ID_PREFIX}${packageId}`);
}

export function workshopWikiEntryId(entryId: string): WikiEntryId {
  return wikiEntryIdSchema.parse(`${WORKSHOP_WIKI_ID_PREFIX}${entryId}`);
}

/** The entry ID of a builtin character or Lore record numbered `id` in its own Dataset. */
export function builtinWikiEntryId(id: number): WikiEntryId {
  // Called per card while filtering; the range check is the schema's pattern.
  if (!Number.isInteger(id) || id < 0 || id > 999_999_999) {
    throw new RangeError(`Not a builtin Wiki record number: ${id}`);
  }
  return `${BUILTIN_WIKI_ENTRY_ID_PREFIX}${id}`;
}

/**
 * The record number of a builtin entry ID; null for a Workshop ID or any other
 * text. A builtin character's number is its permanent applause ID, but Lore
 * reuses the numbers: Lore `wiki:241` of v49-v51 is not character 241.
 */
export function builtinWikiEntryNumber(id: string): number | null {
  const match = BUILTIN_ENTRY_ID_PATTERN.exec(id);
  return match === null ? null : Number(match[1]);
}

/**
 * One string per reference, for map keys and element keys. Neither part holds
 * whitespace, so the space keeps distinct references distinct.
 */
export function wikiEntryReferenceKey({ datasetId, id }: WikiEntryReference): string {
  return `${datasetId} ${id}`;
}

/**
 * The ID of a builtin record in the term index and the committed term
 * summaries, `character:<name>` or `lore:<category>:<record number>`.
 */
export function characterTermRecordId(name: string): string {
  return `character:${name}`;
}

export function loreTermRecordId({ category, id }: Readonly<{ category: string; id: number }>): string {
  return `lore:${category}:${id}`;
}

export const LORE_TERM_RECORD_ID_PATTERN = /^lore:[^:]+:\d+$/;
