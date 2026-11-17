'use client';

import { wikiEntrySearchKey } from '@daoyuan/content/search';
import { useCallback, useDeferredValue, useMemo } from 'react';
import { throttle, useQueryStates } from 'nuqs';
import type { WikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import { AFFILIATIONS } from '@daoyuan/content/character/domain';
import { GENDERS, REALM_TIERS, WORLDS } from '@daoyuan/content/character/domain/contracts';
import {
  galleryHasFemalePortrait,
  galleryHasSpecialPortrait,
  type GalleryCharacter,
  type GalleryOrderMode,
  type GalleryPackage,
  type GallerySource,
} from '@/features/gallery/gallery';
import { galleryFilterOptions, gallerySearchIdentity, gallerySourcePath } from '@/features/gallery/gallery-source';
import { useCatalogSearchSession } from '@/shared/search/CatalogSearchSessionProvider';
import {
  everyOptionSelected,
  facetFilters,
  filterCharacters,
  GALLERY_FACETS,
  galleryFacetFilterGroups,
  hasFilterOptions,
  type GalleryFacet,
  type GalleryFilterGroup,
} from "./filter-characters";
import { normalizeSearchQuery } from '@daoyuan/search/query';
import { WORKSHOP_LIST_PACKAGE_PARAM } from '@daoyuan/content/wiki-dataset/routes';
import { buildGalleryFilterBackgroundSearch, GALLERY_FILTER_RESET, galleryFilterSearchParams, GALLERY_SEARCH_MODE_VALUES, mergeGalleryFilterSearch, type GalleryFilterValues } from '@/features/gallery/navigation/gallery-filter-search-params';
import type { ModalInteractionVariant } from '@/features/modal/navigation/ModalInteractionProvider';
import { useGallerySearchIndex } from "./use-gallery-search-index";
import { rankCatalogSearchItems } from '@daoyuan/search/ranking';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages as galleryMessages } from './gallery-client-messages';

type UseGalleryFiltersInput = {
  characters: GalleryCharacter[];
  /** The packages the package filter offers; fewer than two offer no filter. */
  packages: readonly GalleryPackage[];
  favoriteIds: Set<WikiEntryId>;
  pathname: string;
  source: GallerySource;
  modalVariant: ModalInteractionVariant;
  modalBackgroundSearch?: string;
  onResetModalBackgroundFilters?: (remainingSearch?: string) => void;
};

const QUERY_URL_UPDATES = throttle(300);
const RESET_QUERY_URL_UPDATES = throttle(50);
const NO_FAVORITES: ReadonlySet<WikiEntryId> = new Set();
/** A package filter needs two packages to tell characters apart. */
const MIN_FILTERED_PACKAGES = 2;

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
type GallerySearchMode = GalleryFilterValues['searchMode'];

function hasSameMembers(selected: ReadonlySet<string>, values: readonly string[]): boolean {
  return selected.size === values.length && values.every((value) => selected.has(value));
}

/** The game's values of each facet, which a facet's URL parameter defaults to. */
const FACET_URL_DEFAULTS: Readonly<Record<GalleryFacet, readonly string[]>> = {
  gender: GENDERS,
  world: WORLDS,
  realm: REALM_TIERS,
  affiliation: AFFILIATIONS,
};

/**
 * The options a facet's URL parameter selects: every option while it is the
 * default, else the options it names.
 */
function urlSelection(facet: GalleryFacet, options: readonly string[], urlValues: readonly string[]): Set<string> {
  const named = new Set(urlValues);
  return new Set(hasSameMembers(named, FACET_URL_DEFAULTS[facet]) ? options : options.filter((option) => named.has(option)));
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
  pathname,
  source,
  modalVariant,
  modalBackgroundSearch,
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
    () => (packages.length < MIN_FILTERED_PACKAGES ? [] : packages.map(({ packageId }) => packageId)),
    [packages],
  );
  const setPackageIds = useCallback((selected: Set<string>) => {
    void setFilters({
      [WORKSHOP_LIST_PACKAGE_PARAM]: hasSameMembers(selected, packageIds)
        ? null
        : packageIds.filter((packageId) => selected.has(packageId)),
    });
  }, [packageIds, setFilters]);

  // Off the Gallery URL, an open Gallery modal keeps the filters it was opened with.
  const preservedBackgroundSearch = modalVariant === 'gallery' && pathname !== gallerySourcePath(source)
    ? modalBackgroundSearch
    : undefined;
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
    const { options } = facets[facet];
    void setFilters({ [facet]: everyOptionSelected({ options, selected }) ? null : options.filter((option) => selected.has(option)) });
  }, [facets, setFilters]);
  const packageSelection = effectiveFilters[WORKSHOP_LIST_PACKAGE_PARAM];
  const effectivePackageIds = useMemo(
    () => selectedPackageIds(packageSelection, packageIds),
    [packageIds, packageSelection],
  );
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
  const candidates = useMemo(() => (
    filterCharacters(
      searchedCharacters,
      {
        facets,
        packageIds: packageIds.length === 0 ? null : effectivePackageIds,
        favoritesOnly: effectiveFavoritesOnly,
        favoriteIds: filterFavoriteIds,
      },
    )
  ), [
    effectiveFavoritesOnly,
    effectivePackageIds,
    facets,
    filterFavoriteIds,
    packageIds,
    searchedCharacters,
  ]);
  const filterGroups = useMemo<GalleryFilterGroup[]>(() => [
    ...galleryFacetFilterGroups(filterOptions, facets, setFacetSelection),
    {
      key: 'package' as const,
      sections: [{ values: packageIds }],
      optionLabels: new Map(packages.map(({ packageId, title }) => [packageId, title])),
      selected: effectivePackageIds,
      onChange: setPackageIds,
    },
  ].filter(hasFilterOptions), [
    effectivePackageIds,
    facets,
    filterOptions,
    packageIds,
    packages,
    setFacetSelection,
    setPackageIds,
  ]);
  const activeFilterCount = useMemo(() => [
    searchActive,
    ...GALLERY_FACETS.map((facet) => !everyOptionSelected(facets[facet])),
    !hasSameMembers(effectivePackageIds, packageIds),
    effectiveFavoritesOnly,
  ].filter(Boolean).length, [
    effectiveFavoritesOnly,
    effectivePackageIds,
    facets,
    packageIds,
    searchActive,
  ]);
  const isFilteredView = activeFilterCount > 0;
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
    favoritesOnly: effectiveFavoritesOnly,
    setFavoritesOnly,
    orderMode: effectiveOrderMode,
    setOrderMode,
    candidates,
    searchActive,
    searchIndexState: searchIndex.state,
    preloadSearchIndex: searchIndex.preload,
    retrySearchIndex: searchIndex.retry,
    activeFilterCount,
    isFilteredView,
    hasFemalePortraits,
    hasSpecialPortraits,
    galleryBackgroundSearch,
    resetFilters,
  };
}
