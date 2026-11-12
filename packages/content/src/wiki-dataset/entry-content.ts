import { z } from 'zod';

import { WIKI_CHARACTER_FACET_FIELDS, type WikiCharacterFacetField } from './character-facets';

/**
 * What a writer of a Workshop entry's Wiki document supplies: its text and
 * classification, under one set of limits. The editor's HTTP contract and form
 * and the generation gate all read them here, so a document one writer may
 * store is one every other writer and reader accepts. Identity, images and
 * sources are attached by the application.
 */

export const WIKI_ENTRY_TEXT_LIMITS = Object.freeze({
  title: 200,
  name: 100,
  aliases: 32,
  keywords: 64,
  /** Properties of a character beyond its facets. */
  extras: 32,
  summary: 2_000,
  body: 200_000,
});

/** The most UTF-16 code units the text of one entry can hold under the limits above. */
export const WIKI_ENTRY_TEXT_MAX_CODE_UNITS = WIKI_ENTRY_TEXT_LIMITS.title
  + (WIKI_ENTRY_TEXT_LIMITS.aliases + WIKI_ENTRY_TEXT_LIMITS.keywords) * WIKI_ENTRY_TEXT_LIMITS.name
  + WIKI_ENTRY_TEXT_LIMITS.summary
  + WIKI_ENTRY_TEXT_LIMITS.body
  // A character's facet values and extras; a Lore category is one name and smaller.
  + WIKI_CHARACTER_FACET_FIELDS.length * WIKI_ENTRY_TEXT_LIMITS.title
  + WIKI_ENTRY_TEXT_LIMITS.extras * (WIKI_ENTRY_TEXT_LIMITS.name + WIKI_ENTRY_TEXT_LIMITS.title);

/** One line of visible text without surrounding space. */
function lineSchema(maxLength: number) {
  return z.string().min(1).max(maxLength).refine(
    (value) => value.trim() === value && !/[\u0000-\u001f\u007f]/u.test(value),
    'Expected one trimmed line',
  );
}

function uniqueLinesSchema(maxItems: number) {
  return z.array(lineSchema(WIKI_ENTRY_TEXT_LIMITS.name)).max(maxItems).refine(
    (values) => new Set(values).size === values.length,
    'Expected unique values',
  );
}

const wikiEntryTextShape = {
  title: lineSchema(WIKI_ENTRY_TEXT_LIMITS.title),
  aliases: uniqueLinesSchema(WIKI_ENTRY_TEXT_LIMITS.aliases),
  keywords: uniqueLinesSchema(WIKI_ENTRY_TEXT_LIMITS.keywords),
  summary: z.string().max(WIKI_ENTRY_TEXT_LIMITS.summary),
  body: z.string().max(WIKI_ENTRY_TEXT_LIMITS.body),
};

const facetFieldNames: ReadonlySet<string> = new Set(WIKI_CHARACTER_FACET_FIELDS);

/**
 * A character's facets as a writer gives them: each one optional line of
 * text, never limited to the values the game defines. They are normalized
 * where the document is stored.
 */
const facetsSchema = z.strictObject(Object.fromEntries(
  WIKI_CHARACTER_FACET_FIELDS.map((field) => [field, lineSchema(WIKI_ENTRY_TEXT_LIMITS.title).optional()]),
) as Record<WikiCharacterFacetField, z.ZodOptional<ReturnType<typeof lineSchema>>>);

/** Properties the facets do not cover, by name; a facet's own name belongs in `facets`. */
const extrasSchema = z.record(
  lineSchema(WIKI_ENTRY_TEXT_LIMITS.name).refine(
    (name) => !facetFieldNames.has(name),
    'A facet belongs in facets',
  ),
  lineSchema(WIKI_ENTRY_TEXT_LIMITS.title),
).refine(
  (extras) => Object.keys(extras).length <= WIKI_ENTRY_TEXT_LIMITS.extras,
  'Too many properties',
);

/** The text a writer supplies. Identity, images and sources are attached by the application. */
export const wikiEntryContentSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    ...wikiEntryTextShape,
    kind: z.literal('character'),
    facets: facetsSchema,
    extras: extrasSchema,
  }),
  z.strictObject({
    ...wikiEntryTextShape,
    kind: z.literal('lore'),
    // A category is one path segment of the Wiki's Lore routes.
    category: lineSchema(WIKI_ENTRY_TEXT_LIMITS.name).refine(
      (value) => !/[/\\]/u.test(value),
      'A category cannot contain a slash',
    ),
  }),
]);
export type WikiEntryContent = z.infer<typeof wikiEntryContentSchema>;
