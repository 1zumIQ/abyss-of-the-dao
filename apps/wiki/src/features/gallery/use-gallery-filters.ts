'use client';

import { wikiEntrySearchKey } from '@daoyuan/content/search/keys';
import { useCallback, useDeferredValue, useMemo, useState } from 'react';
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
import { buildGalleryFilterBackgroundSearch, GALLERY_FILTER_RESET, galleryFilterSearchParams, hasSameMembers, mergeGalleryFilterSearch, type GalleryFilterValues } from '@/features/gallery/navigation/gallery-filter-search-params';
import { useGallerySearchIndex } from "./use-gallery-search-index";
import { rankCatalogSearchItems } from '@daoyuan/search/ranking';

type UseGalleryFiltersInput = {
  characters: GalleryCharacter[];
  /** The packages the package filter offers; fewer than two offer no filter. */
  packages: readonly GalleryPackage[];
  favoriteIds: Set<WikiEntryId>;
  source: GallerySource;
  map?: typeof import('./components/WorldMapFilter');
  preservedBackgroundSearch?: string;
  onResetModalBackgroundFilters?: (remainingSearch?: string) => void;
};

const QUERY_URL_UPDATES = throttle(300);
const RESET_QUERY_URL_UPDATES = throttle(50);
const NO_FAVORITES: ReadonlySet<WikiEntryId> = new Set();
const NO_LOCATIONS: ReadonlySet<string> = new Set();

/** What narrows the gallery now, in the order the panel names it. */
export type ActiveGalleryFilter = 'search' | GalleryFilter;
type GallerySearchMode = GalleryFilterValues['searchMode'];

// The modal's return URL and the gallery URL can spell the same selection
// differently. Keep the inputs to filtering stable across that handoff.
function useFilterSelection(values: readonly string[] | null) {
  const [selection, setSelection] = useState(values);
  if (selection === values || (selection && values && hasSameMembers(selection, values))) return selection;
  setSelection(values);
  return values;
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
  map,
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
  const gender = useFilterSelection(effectiveFilters.gender);
  const world = useFilterSelection(effectiveFilters.world);
  const realm = useFilterSelection(effectiveFilters.realm);
  const affiliation = useFilterSelection(effectiveFilters.affiliation);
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
  const packageSelection = useFilterSelection(effectiveFilters[WORKSHOP_LIST_PACKAGE_PARAM]);
  const effectivePackageIds = useMemo(
    () => selectedPackageIds(packageSelection, packageIds),
    [packageIds, packageSelection],
  );
  const placeSelection = useFilterSelection(effectiveFilters.place);
  const locationIds = useMemo(
    () => map && placeSelection ? map.selectedPlaces(placeSelection) : NO_LOCATIONS,
    [map, placeSelection],
  );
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
    inPlace: locationIds.size > 0 ? map?.inPlaces(locationIds) : undefined,
    favoritesOnly: effectiveFavoritesOnly,
    favoriteIds: filterFavoriteIds,
  }), [
    effectiveFavoritesOnly,
    effectivePackageIds,
    facets,
    filterFavoriteIds,
    locationIds,
    map,
    packageIds,
  ]);
  const { shown: candidates, options: reach, mapped: mappedCharacters } = useMemo(
    () => filterCharacters(searchedCharacters, characterFilters),
    [characterFilters, searchedCharacters],
  );
  const filterGroups = useMemo<GalleryFilterGroup[]>(() => [
    ...galleryFacetFilterGroups(filterOptions, facets, reach, setFacetSelection),
    {
      key: 'package' as const,
      sections: [{ values: packageIds }],
      optionLabels: new Map(packages.map(({ packageId, title }) => [packageId, title])),
      selected: effectivePackageIds,
      reach: reach.package,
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

  const resetSearch = useMemo(
    () => buildGalleryFilterBackgroundSearch({ ...effectiveFilters, ...GALLERY_FILTER_RESET }),
    [effectiveFilters],
  );
  const resetFilters = useCallback(() => {
    onResetModalBackgroundFilters?.(resetSearch);
    void setFilters(GALLERY_FILTER_RESET, { limitUrlUpdates: RESET_QUERY_URL_UPDATES });
  }, [onResetModalBackgroundFilters, resetSearch, setFilters]);

  return {
    searchable,
    query: effectiveQuery,
    setQuery,
    searchMode: effectiveSearchMode,
    setSearchMode,
    filterGroups,
    locationIds,
    placeLinked: Boolean(placeSelection?.length),
    setLocation,
    mappedCharacters,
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
