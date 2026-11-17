import {
  createLoader,
  createMultiParser,
  createParser,
  createSerializer,
  parseAsArrayOf,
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

export const GALLERY_SEARCH_MODE_VALUES = ['keywords', 'fulltext'] as const;

function hasSameMembers(left: readonly string[], right: readonly string[]): boolean {
  const rightValues = new Set(right);
  return new Set(left).size === rightValues.size && left.every((value) => rightValues.has(value));
}

const commaSeparatedStrings = parseAsArrayOf(parseAsString);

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
 * lists them. Filter sets default to every value of their domain. The
 * Workshop gallery's packages are its catalog's, so their filter has no
 * default here: absent, it selects every package.
 */
export const galleryFilterSearchParams = {
  q: parseAsString.withDefault(''),
  searchMode: parseAsStringLiteral(GALLERY_SEARCH_MODE_VALUES).withDefault('keywords'),
  gender: parseAsFilterSet(GENDERS),
  world: parseAsFilterSet(WORLDS),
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

/** Filter sets whose values a Workshop package may write itself, beyond the game's. */
const OPEN_FILTER_SETS: ReadonlySet<string> = new Set<GalleryFilterKey>(['affiliation']);

/**
 * Modal background searches repeat a filter-set parameter per value, list the
 * domain values first in domain order, and read back only domain values,
 * except from an open set, which keeps every value.
 */
function parseAsBackgroundFilterSet(values: readonly string[], open: boolean) {
  const domain = new Set(values);
  return createMultiParser<string[]>({
    parse: (queries) => queries
      .flatMap((query) => query.split(','))
      .filter((value) => open || domain.has(value)),
    serialize: (selected) => [
      ...values.filter((value) => selected.includes(value)),
      ...new Set(selected.filter((value) => !domain.has(value))),
    ],
    eq: hasSameMembers,
  }).withDefault([...values]);
}

// The background variant keeps each field's parser and swaps only the URL
// encoding of filter sets, whose values have the same type in both maps.
const galleryBackgroundSearchParams = Object.fromEntries(
  Object.entries(galleryFilterSearchParams).map(([key, parser]) => [
    key,
    'defaultValue' in parser && Array.isArray(parser.defaultValue) ? parseAsBackgroundFilterSet(parser.defaultValue, OPEN_FILTER_SETS.has(key)) : parser,
  ]),
) as GalleryFilterSearchParams;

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
