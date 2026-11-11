import {
  AFFILIATIONS,
  GENDERS,
  REALM_TIERS,
  WORLDS,
} from '@daoyuan/content/character/domain';

/**
 * The facets every Wiki character can carry, builtin or Workshop, under the
 * names of the builtin character record. The list is the one place a facet is
 * added: schemas, the editor, entry summaries and filters are built from it.
 * Every facet is optional text. An absent facet means "unknown"; nothing here
 * limits what a package may write, so a package can extend the game with its
 * own worlds, realm tiers or factions. What a value should be is the writing
 * rule's concern, not the schema's.
 * See docs/architecture/wiki-datasets-and-workshop-publishing.md, "Character
 * facets".
 */
export const WIKI_CHARACTER_FACET_FIELDS = ['gender', 'world', 'realm', 'realmTier', 'affiliation'] as const;
export type WikiCharacterFacetField = typeof WIKI_CHARACTER_FACET_FIELDS[number];
export type WikiCharacterFacets = Readonly<Partial<Record<WikiCharacterFacetField, string>>>;

/** How the builtin record spells "unknown". A Workshop character leaves the facet out instead. */
export const WIKI_CHARACTER_FACET_UNKNOWN = '未知';

/**
 * The values the game itself defines, where it defines them. They are read
 * from the builtin character contract and only used to recognize a value, so
 * that the same value is the same filter option; they never reject one.
 */
const BUILTIN_FACET_VALUES: Readonly<Partial<Record<WikiCharacterFacetField, readonly string[]>>> = {
  gender: GENDERS,
  world: WORLDS,
  realmTier: REALM_TIERS,
  affiliation: AFFILIATIONS,
};

/** Facets whose text may name several values, as the builtin `affiliation` does. */
const MULTI_VALUE_FIELDS: ReadonlySet<WikiCharacterFacetField> = new Set(['affiliation']);
const VALUE_SEPARATOR = /[、,，;；/／+]/u;
const VALUE_JOINER = '、';

function comparisonKey(value: string): string {
  return value.normalize('NFKC').replace(/\s+/gu, '').toLocaleLowerCase('zh-CN');
}

const builtinSpellings = new Map(
  WIKI_CHARACTER_FACET_FIELDS.map((field) => [
    field,
    new Map((BUILTIN_FACET_VALUES[field] ?? []).map((value) => [comparisonKey(value), value])),
  ]),
);

/** The builtin values of a facet in the game's own order; empty for a facet the game leaves open. */
export function builtinWikiCharacterFacetValues(field: WikiCharacterFacetField): readonly string[] {
  return (BUILTIN_FACET_VALUES[field] ?? []).filter((value) => value !== WIKI_CHARACTER_FACET_UNKNOWN);
}

function normalizeOne(field: WikiCharacterFacetField, text: string): string | null {
  const value = text.normalize('NFC').trim();
  if (value.length === 0 || value === WIKI_CHARACTER_FACET_UNKNOWN) return null;
  return builtinSpellings.get(field)?.get(comparisonKey(value)) ?? value;
}

/**
 * One facet value as it is stored: trimmed, in the builtin spelling when it
 * names a builtin value, and null when it is empty or says "unknown".
 */
export function normalizeWikiCharacterFacetValue(field: WikiCharacterFacetField, text: string): string | null {
  if (!MULTI_VALUE_FIELDS.has(field)) return normalizeOne(field, text);
  const values = [...new Set(text.split(VALUE_SEPARATOR).flatMap((part) => normalizeOne(field, part) ?? []))];
  return values.length === 0 ? null : values.join(VALUE_JOINER);
}

/** Facets as they are stored: each value normalized, unknown ones left out, in field order. */
export function normalizeWikiCharacterFacets(
  facets: Readonly<Partial<Record<WikiCharacterFacetField, string | undefined>>>,
): WikiCharacterFacets {
  const normalized: Partial<Record<WikiCharacterFacetField, string>> = {};
  for (const field of WIKI_CHARACTER_FACET_FIELDS) {
    const value = normalizeWikiCharacterFacetValue(field, facets[field] ?? '');
    if (value !== null) normalized[field] = value;
  }
  return normalized;
}

/**
 * The filter options a character takes for one facet: its value, each value
 * of a facet that names several, or none when the facet is unknown. Builtin
 * records spell unknown out; both forms give the same answer.
 */
export function wikiCharacterFacetOptions(
  field: WikiCharacterFacetField,
  facets: WikiCharacterFacets,
): readonly string[] {
  const value = normalizeWikiCharacterFacetValue(field, facets[field] ?? '');
  if (value === null) return [];
  return MULTI_VALUE_FIELDS.has(field) ? value.split(VALUE_JOINER) : [value];
}
