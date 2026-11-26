import {
  createLoader,
  createMultiParser,
  createParser,
  createSerializer,
  parseAsBoolean,
  parseAsString,
  parseAsStringLiteral,
  type inferParserType,
  type Nullable,
} from 'nuqs';
import { AFFILIATIONS } from '@daoyuan/content/character/domain';
import { GENDERS, REALM_TIERS, WORLDS } from '@daoyuan/content/character/domain/contracts';
import { WORKSHOP_LIST_PACKAGE_PARAM } from '@daoyuan/content/wiki-dataset/routes';
import { GALLERY_ORDER_MODES } from '@/features/gallery/gallery';
import { commaSeparatedStrings, commaSeparatedWorlds } from '@/shared/character/facet-filter-values';

export const GALLERY_SEARCH_MODE_VALUES = ['keywords', 'fulltext'] as const;

function hasSameMembers(left: readonly string[], right: readonly string[]): boolean {
  const rightValues = new Set(right);
  return new Set(left).size === rightValues.size && left.every((value) => rightValues.has(value));
}

function parseFilterQueries(queries: readonly string[], list: typeof commaSeparatedStrings): string[] {
  return queries.flatMap((query) => list.parse(query) ?? []);
}

/** A filter set is in its default state whenever every domain value is selected. */
function parseAsFilterSet(values: readonly string[]) {
  return createParser({
    parse: commaSeparatedStrings.parse,
    serialize: commaSeparatedStrings.serialize,
    eq: hasSameMembers,
  }).withDefault([...values]);
}

/**
 * Gallery filter search parameters, in the order a modal background search
 * lists them. The world and package filters select all options when absent,
 * including the ones a Workshop package adds.
 */
export const galleryFilterSearchParams = {
  q: parseAsString.withDefault(''),
  searchMode: parseAsStringLiteral(GALLERY_SEARCH_MODE_VALUES).withDefault('keywords'),
  gender: parseAsFilterSet(GENDERS),
  world: createMultiParser<string[]>({
    parse: (queries) => parseFilterQueries(queries, commaSeparatedWorlds),
    serialize: (values) => [commaSeparatedWorlds.serialize(values)],
    eq: hasSameMembers,
  }),
  realm: parseAsFilterSet(REALM_TIERS),
  affiliation: parseAsFilterSet(AFFILIATIONS),
  [WORKSHOP_LIST_PACKAGE_PARAM]: commaSeparatedStrings,
  favorites: parseAsBoolean.withDefault(false),
  sort: parseAsStringLiteral(GALLERY_ORDER_MODES).withDefault('discovery'),
};

type GalleryFilterSearchParams = typeof galleryFilterSearchParams;
export type GalleryFilterKey = keyof GalleryFilterSearchParams;
export type GalleryFilterValues = inferParserType<GalleryFilterSearchParams>;

export const GALLERY_FILTER_KEYS = Object.keys(galleryFilterSearchParams) as GalleryFilterKey[];

const GALLERY_FILTER_KEYS_KEPT_ON_RESET = new Set<GalleryFilterKey>(['sort', 'searchMode']);

/** Clears every filter while keeping how results are ordered and searched. */
export const GALLERY_FILTER_RESET: Partial<Nullable<GalleryFilterValues>> = Object.fromEntries(
  GALLERY_FILTER_KEYS
    .filter((key) => !GALLERY_FILTER_KEYS_KEPT_ON_RESET.has(key))
    .map((key) => [key, null]),
);

/**
 * Modal background searches repeat a filter-set parameter per value, list the
 * domain values first in domain order, and read back only domain values,
 * except from an open set, which keeps every value.
 */
function parseAsBackgroundFilterSet(values: readonly string[], open: boolean, list = commaSeparatedStrings) {
  const domain = new Set(values);
  return createMultiParser<string[]>({
    parse: (queries) => parseFilterQueries(queries, list).filter((value) => open || domain.has(value)),
    serialize: (selected) => [
      ...values.filter((value) => selected.includes(value)),
      ...new Set(selected.filter((value) => !domain.has(value))),
    ].map((value) => list.serialize([value])),
    eq: hasSameMembers,
  });
}

const galleryBackgroundSearchParams = {
  ...galleryFilterSearchParams,
  gender: parseAsBackgroundFilterSet(GENDERS, false).withDefault(galleryFilterSearchParams.gender.defaultValue),
  world: parseAsBackgroundFilterSet(WORLDS, true, commaSeparatedWorlds),
  realm: parseAsBackgroundFilterSet(REALM_TIERS, false).withDefault(galleryFilterSearchParams.realm.defaultValue),
  affiliation: parseAsBackgroundFilterSet(AFFILIATIONS, true).withDefault(galleryFilterSearchParams.affiliation.defaultValue),
};

const serializeGalleryBackgroundSearch = createSerializer(galleryBackgroundSearchParams);
const loadGalleryBackgroundSearch = createLoader(galleryBackgroundSearchParams);

/** Builds the modal background search for the given non-default filter values. */
export function buildGalleryFilterBackgroundSearch(
  values: Partial<Nullable<GalleryFilterValues>>,
): string | undefined {
  const search = new URLSearchParams(serializeGalleryBackgroundSearch(values)).toString();
  return search ? `?${search}` : undefined;
}

/** Values a preserved background search carries override the current ones. */
export function mergeGalleryFilterSearch(
  current: GalleryFilterValues,
  search: URLSearchParams,
): GalleryFilterValues {
  const preserved = loadGalleryBackgroundSearch(search);
  const merged = { ...current };
  for (const key of GALLERY_FILTER_KEYS) {
    if (search.has(key)) Object.assign(merged, { [key]: preserved[key] });
  }
  return merged;
}
