'use client';

import { wikiEntrySearchKey } from '@daoyuan/content/search';
import { useCallback, useDeferredValue, useMemo } from 'react';
import { throttle, useQueryStates } from 'nuqs';
import type { WikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import {
  galleryHasFemalePortrait,
  galleryHasSpecialPortrait,
  type GalleryCharacter,
  type GalleryOrderMode,
  type GalleryPackage,
  type GallerySource,
} from '@/features/gallery/gallery';
import { galleryFilterOptions, gallerySearchIdentity } from '@/features/gallery/gallery-source';
import { useCatalogSearchSession } from '@/shared/search/CatalogSearchSessionProvider';
import {
  everyOptionSelected,
  facetFilters,
  facetsWithinWorlds,
  filterCharacters,
  filterReach,
  GALLERY_FACETS,
  galleryFacetFilterGroups,
  hasFilterOptions,
  MIN_FILTER_OPTIONS,
  type GalleryFacet,
  type GalleryFilter,
  type GalleryFilterGroup,
} from "./filter-characters";
import { normalizeSearchQuery } from '@daoyuan/search/query';
import { WORKSHOP_LIST_PACKAGE_PARAM } from '@daoyuan/content/wiki-dataset/routes';
import { LOCATION_IDS } from '@daoyuan/world-map/atlas';
import { buildGalleryFilterBackgroundSearch, GALLERY_FILTER_RESET, galleryFilterSearchParams, GALLERY_SEARCH_MODE_VALUES, mergeGalleryFilterSearch, type GalleryFilterValues } from '@/features/gallery/navigation/gallery-filter-search-params';
import { useGallerySearchIndex } from "./use-gallery-search-index";
import { rankCatalogSearchItems } from '@daoyuan/search/ranking';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages as galleryMessages } from './gallery-client-messages';

type UseGalleryFiltersInput = {
  characters: GalleryCharacter[];
  /** The packages the package filter offers; fewer than two offer no filter. */
  packages: readonly GalleryPackage[];
  favoriteIds: Set<WikiEntryId>;
  source: GallerySource;
  preservedBackgroundSearch?: string;
  onResetModalBackgroundFilters?: (remainingSearch?: string) => void;
};

const QUERY_URL_UPDATES = throttle(300);
const RESET_QUERY_URL_UPDATES = throttle(50);
const NO_FAVORITES: ReadonlySet<WikiEntryId> = new Set();
const NO_LOCATIONS: ReadonlySet<string> = new Set();

export const GALLERY_SEARCH_MODES = [
  { value: GALLERY_SEARCH_MODE_VALUES[0], label: 'keywordSearch', description: 'keywordSearchDescription' },
  { value: GALLERY_SEARCH_MODE_VALUES[1], label: 'fullTextSearch', description: 'fullTextSearchDescription' },
] as const;

/** The search modes in the reader's language, for a SearchModeSwitch. */
export function useGallerySearchModes() {
  const t = useTranslations(galleryMessages);
  return useMemo(() => [
    { ...GALLERY_SEARCH_MODES[0], label: t(GALLERY_SEARCH_MODES[0].label), description: t(GALLERY_SEARCH_MODES[0].description) },
    { ...GALLERY_SEARCH_MODES[1], label: t(GALLERY_SEARCH_MODES[1].label), description: t(GALLERY_SEARCH_MODES[1].description) },
  ] as const, [t]);
}
/** What narrows the gallery now, in the order the panel names it. */
export type ActiveGalleryFilter = 'search' | GalleryFilter;
type GallerySearchMode = GalleryFilterValues['searchMode'];

function hasSameMembers(selected: ReadonlySet<string>, values: readonly string[]): boolean {
  return selected.size === values.length && values.every((value) => selected.has(value));
}

/**
 * The options a facet's URL parameter selects: every option while it is the
 * default, else the options it names.
 */
function urlSelection(facet: GalleryFacet, options: readonly string[], urlValues: readonly string[] | null): Set<string> {
  if (urlValues === null) return new Set(options);
  const parser = galleryFilterSearchParams[facet];
  const named = new Set(urlValues);
  const usesDefault = 'defaultValue' in parser && hasSameMembers(named, parser.defaultValue);
  return new Set(usesDefault ? options : options.filter((option) => named.has(option)));
}

/**
 * The packages a package selection names: those of the URL that the gallery
 * lists, or all of them when the URL names none or none the gallery lists,
 * as a link to a removed package would. An empty selection selects none.
 */
function selectedPackageIds(selection: readonly string[] | null, packageIds: readonly string[]): Set<string> {
  if (selection === null) return new Set(packageIds);
  const listed = packageIds.filter((packageId) => selection.includes(packageId));
  return selection.length > 0 && listed.length === 0 ? new Set(packageIds) : new Set(listed);
}

export function useGalleryFilters({
  characters,
  packages,
  favoriteIds,
  source,
  preservedBackgroundSearch,
  onResetModalBackgroundFilters,
}: UseGalleryFiltersInput) {
  const [filters, setFilters] = useQueryStates(galleryFilterSearchParams, {
    history: 'replace',
    shallow: true,
  });
  const setQuery = useCallback((value: string) => {
    void setFilters({ q: value }, { limitUrlUpdates: QUERY_URL_UPDATES });
  }, [setFilters]);
  const setSearchMode = useCallback((mode: GallerySearchMode) => {
    void setFilters({ searchMode: mode });
  }, [setFilters]);
  const setOrderMode = useCallback((mode: GalleryOrderMode) => {
    void setFilters({ sort: mode });
  }, [setFilters]);
  const setFavoritesOnly = useCallback((value: boolean) => {
    void setFilters({ favorites: value });
  }, [setFilters]);
  const packageIds = useMemo(
    () => (packages.length < MIN_FILTER_OPTIONS ? [] : packages.map(({ packageId }) => packageId)),
    [packages],
  );
  const setPackageIds = useCallback((selected: Set<string>) => {
    void setFilters({
      [WORKSHOP_LIST_PACKAGE_PARAM]: hasSameMembers(selected, packageIds)
        ? null
        : packageIds.filter((packageId) => selected.has(packageId)),
    });
  }, [packageIds, setFilters]);

  const effectiveFilters = useMemo<GalleryFilterValues>(() => (
    preservedBackgroundSearch
      ? mergeGalleryFilterSearch(filters, new URLSearchParams(preservedBackgroundSearch))
      : filters
  ), [filters, preservedBackgroundSearch]);

  const effectiveQuery = effectiveFilters.q;
  const effectiveSearchMode = effectiveFilters.searchMode;
  const filterOptions = useMemo(() => galleryFilterOptions(source, characters), [characters, source]);
  const { gender, world, realm, affiliation } = effectiveFilters;
  const facets = useMemo(
    () => facetFilters(filterOptions, (facet, options) => urlSelection(facet, options, { gender, world, realm, affiliation }[facet])),
    [affiliation, filterOptions, gender, realm, world],
  );
  // Every option selected is the URL's default, whatever the options are.
  const setFacetSelection = useCallback((facet: GalleryFacet, selected: Set<string>) => {
    const selections = { ...(facet === 'world' ? facetsWithinWorlds(filterOptions, facets, selected) : {}), [facet]: selected };
    void setFilters(Object.fromEntries(GALLERY_FACETS.flatMap((key) => {
      const selection = selections[key];
      if (!selection) return [];
      const { options } = facets[key];
      return [[key, everyOptionSelected({ options, selected: selection }) ? null : options.filter((option) => selection.has(option))]];
    })));
  }, [facets, filterOptions, setFilters]);
  const packageSelection = effectiveFilters[WORKSHOP_LIST_PACKAGE_PARAM];
  const effectivePackageIds = useMemo(
    () => selectedPackageIds(packageSelection, packageIds),
    [packageIds, packageSelection],
  );
  // The atlas describes the game's own characters; a Workshop character carries nothing that places it.
  const placeSelection = source.kind === 'builtin' ? effectiveFilters.place : null;
  const locationIds = useMemo(() => {
    if (!placeSelection) return NO_LOCATIONS;
    const named = new Set(placeSelection);
    return new Set(LOCATION_IDS.filter((id) => named.has(id)));
  }, [placeSelection]);
  const setLocation = useCallback((id: string | null) => {
    void setFilters({ place: id === null ? null : [id] });
  }, [setFilters]);
  const effectiveFavoritesOnly = effectiveFilters.favorites;
  const effectiveOrderMode = effectiveFilters.sort;
  // A catalog that publishes no search of the gallery's source offers no search: a query is ignored.
  const searchable = useCatalogSearchSession(gallerySearchIdentity(source).sourceVersion) !== null;
  // The input shows every keystroke; search, filtering and the grid follow a
  // deferred query, so typing stays responsive while results catch up.
  const deferredQuery = useDeferredValue(effectiveQuery);
  const normalizedQuery = normalizeSearchQuery(deferredQuery);
  const searchActive = searchable && normalizedQuery.length > 0;
  const expectedEntryIds = useMemo(
    () => characters.map((character) => character.entryId),
    [characters],
  );
  const searchIndex = useGallerySearchIndex({
    source,
    expectedEntryIds,
    query: deferredQuery,
    enabled: searchActive,
    includeContent: effectiveSearchMode === 'fulltext',
  });
  const searchHits = searchIndex.state.status === 'ready' ? searchIndex.state.hits : null;
  const searchedCharacters = useMemo(
    () => searchHits
      ? rankCatalogSearchItems(
        characters,
        searchHits,
        (character) => wikiEntrySearchKey('character', character.entryId),
      )
      : characters,
    [characters, searchHits],
  );
  const galleryBackgroundSearch = useMemo(
    () => buildGalleryFilterBackgroundSearch(effectiveFilters),
    [effectiveFilters],
  );
  const filterFavoriteIds = effectiveFavoritesOnly ? favoriteIds : NO_FAVORITES;
  const characterFilters = useMemo(() => ({
    facets,
    packageIds: packageIds.length === 0 ? null : effectivePackageIds,
    locationIds,
    favoritesOnly: effectiveFavoritesOnly,
    favoriteIds: filterFavoriteIds,
  }), [
    effectiveFavoritesOnly,
    effectivePackageIds,
    facets,
    filterFavoriteIds,
    locationIds,
    packageIds,
  ]);
  const candidates = useMemo(() => filterCharacters(searchedCharacters, characterFilters), [characterFilters, searchedCharacters]);
  const reach = useMemo(() => filterReach(searchedCharacters, characterFilters), [characterFilters, searchedCharacters]);
  const filterGroups = useMemo<GalleryFilterGroup[]>(() => [
    ...galleryFacetFilterGroups(filterOptions, facets, reach.options, setFacetSelection),
    {
      key: 'package' as const,
      sections: [{ values: packageIds }],
      optionLabels: new Map(packages.map(({ packageId, title }) => [packageId, title])),
      selected: effectivePackageIds,
      reach: reach.options.package,
      onChange: setPackageIds,
    },
  ].filter(hasFilterOptions), [
    effectivePackageIds,
    facets,
    filterOptions,
    packageIds,
    packages,
    reach,
    setFacetSelection,
    setPackageIds,
  ]);
  const activeFilters = useMemo(() => {
    const active: ActiveGalleryFilter[] = [];
    if (searchActive) active.push('search');
    if (locationIds.size > 0) active.push('place');
    active.push(...GALLERY_FACETS.filter((facet) => !everyOptionSelected(facets[facet])));
    if (!hasSameMembers(effectivePackageIds, packageIds)) active.push('package');
    if (effectiveFavoritesOnly) active.push('favorites');
    return active;
  }, [
    effectiveFavoritesOnly,
    effectivePackageIds,
    facets,
    locationIds,
    packageIds,
    searchActive,
  ]);
  const hasFemalePortraits = useMemo(() => characters.some(galleryHasFemalePortrait), [characters]);
  const hasSpecialPortraits = useMemo(() => characters.some(galleryHasSpecialPortrait), [characters]);

  const resetFilters = useCallback(() => {
    onResetModalBackgroundFilters?.(
      buildGalleryFilterBackgroundSearch({ ...effectiveFilters, ...GALLERY_FILTER_RESET }),
    );
    void setFilters(GALLERY_FILTER_RESET, { limitUrlUpdates: RESET_QUERY_URL_UPDATES });
  }, [effectiveFilters, onResetModalBackgroundFilters, setFilters]);

  return {
    searchable,
    query: effectiveQuery,
    setQuery,
    searchMode: effectiveSearchMode,
    setSearchMode,
    filterGroups,
    locationIds,
    setLocation,
    mappedCharacters: reach.mapped,
    favoritesOnly: effectiveFavoritesOnly,
    setFavoritesOnly,
    orderMode: effectiveOrderMode,
    setOrderMode,
    candidates,
    searchActive,
    searchIndexState: searchIndex.state,
    preloadSearchIndex: searchIndex.preload,
    retrySearchIndex: searchIndex.retry,
    activeFilters,
    hasFemalePortraits,
    hasSpecialPortraits,
    galleryBackgroundSearch,
    resetFilters,
  };
}
