import { z } from 'zod';

import {
  BUILTIN_WIKI_DATASET_ID_PREFIX,
  BUILTIN_WIKI_ENTRY_ID_PREFIX,
  WORKSHOP_WIKI_ENTRY_ID_PATTERN,
  WORKSHOP_WIKI_ID_PREFIX,
} from '@daoyuan/content/workshop-identity';

/**
 * Wiki content identity: the Dataset and entry IDs of the Dataset contract and
 * the one boundary that maps them to legacy numeric applause IDs. This module
 * carries no document schema, so browser code can import it alone.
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

/** The record number of a builtin entry ID; null for a Workshop ID or any other text. */
export function builtinWikiEntryNumber(id: string): number | null {
  const match = BUILTIN_ENTRY_ID_PATTERN.exec(id);
  return match === null ? null : Number(match[1]);
}

export function builtinWikiEntryReference(versionKey: string, id: number): WikiEntryReference {
  return { datasetId: builtinWikiDatasetId(versionKey), id: builtinWikiEntryId(id) };
}

/**
 * One string per reference, for map keys and element keys. Neither part holds
 * whitespace, so the space keeps distinct references distinct.
 */
export function wikiEntryReferenceKey({ datasetId, id }: WikiEntryReference): string {
  return `${datasetId} ${id}`;
}

export function sameWikiEntryReference(left: WikiEntryReference, right: WikiEntryReference): boolean {
  return left.datasetId === right.datasetId && left.id === right.id;
}

/**
 * The legacy applause boundary. A builtin character `wiki:<n>` is applause
 * character `<n>`, the permanent registry number it keeps in every game
 * version. The kind is required because Lore reuses the numbers: Lore
 * `wiki:241` of v49-v51 is not character 241. Workshop entries have no
 * applause identity and never borrow a same-name builtin's.
 */
export function applauseCharacterIdOfEntry(
  entry: Readonly<{ kind: WikiEntryKind; id: string }>,
): number | null {
  if (entry.kind !== 'character') return null;
  const number = builtinWikiEntryNumber(entry.id);
  return number !== null && number > 0 ? number : null;
}
