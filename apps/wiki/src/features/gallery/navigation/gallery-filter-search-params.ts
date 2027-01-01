import {
  createLoader,
  createMultiParser,
  createSerializer,
  parseAsBoolean,
  parseAsString,
  parseAsStringLiteral,
  type inferParserType,
  type Nullable,
} from 'nuqs';
import { GENDERS, REALM_TIERS, WORLDS } from '@daoyuan/content/character/domain/contracts';
import { WORKSHOP_LIST_PACKAGE_PARAM } from '@daoyuan/content/wiki-dataset/routes';
import { BUILTIN_GALLERY_AFFILIATIONS } from '@/features/gallery/filter-characters';
import { GALLERY_ORDER_MODES } from '@/features/gallery/gallery';
import { GALLERY_SEARCH_MODE_VALUES } from '@/features/gallery/gallery-search-modes';
import { commaSeparatedStrings, commaSeparatedWorlds } from '@/shared/character/facet-filter-values';

/** Whether two selections name the same values, whatever their order or repeats. */
export function hasSameMembers(left: Iterable<string>, right: Iterable<string>): boolean {
  const [leftValues, rightValues] = [new Set(left), new Set(right)];
  return leftValues.size === rightValues.size && [...leftValues].every((value) => rightValues.has(value));
}

function parseFilterQueries(queries: readonly string[], list: typeof commaSeparatedStrings): string[] {
  return queries.flatMap((query) => list.parse(query) ?? []);
}

/** Gallery URLs write one list. Modal return URLs can repeat the same key. */
function parseAsFilterSet(list = commaSeparatedStrings) {
  return createMultiParser<string[]>({
    parse: (queries) => parseFilterQueries(queries, list),
    serialize: (values) => [list.serialize(values)],
    eq: hasSameMembers,
  });
}

const filterSet = parseAsFilterSet();

/**
 * Gallery filter search parameters, in the order a modal background search
 * lists them. The world and package filters select all options when absent,
 * including the ones a Workshop package adds. The place filter names locations
 * of the world map and, when absent, filters by none.
 */
export const galleryFilterSearchParams = {
  q: parseAsString.withDefault(''),
  searchMode: parseAsStringLiteral(GALLERY_SEARCH_MODE_VALUES).withDefault('keywords'),
  gender: filterSet.withDefault([...GENDERS]),
  world: parseAsFilterSet(commaSeparatedWorlds),
  realm: filterSet.withDefault([...REALM_TIERS]),
  affiliation: filterSet.withDefault(BUILTIN_GALLERY_AFFILIATIONS),
  [WORKSHOP_LIST_PACKAGE_PARAM]: commaSeparatedStrings,
  place: commaSeparatedStrings,
  favorites: parseAsBoolean.withDefault(false),
  sort: parseAsStringLiteral(GALLERY_ORDER_MODES).withDefault('discovery'),
};

type GalleryFilterSearchParams = typeof galleryFilterSearchParams;
type GalleryFilterKey = keyof GalleryFilterSearchParams;
export type GalleryFilterValues = inferParserType<GalleryFilterSearchParams>;

const GALLERY_FILTER_KEYS = Object.keys(galleryFilterSearchParams) as GalleryFilterKey[];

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
  affiliation: parseAsBackgroundFilterSet(BUILTIN_GALLERY_AFFILIATIONS, true).withDefault(galleryFilterSearchParams.affiliation.defaultValue),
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
