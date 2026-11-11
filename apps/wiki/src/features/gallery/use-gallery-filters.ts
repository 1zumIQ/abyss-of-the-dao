'use client';

import { wikiEntrySearchKey } from '@daoyuan/content/search';
import { useCallback, useMemo } from 'react';
import { throttle, useQueryStates } from 'nuqs';
import type { WikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import {
  AFFILIATIONS,
  GENDERS,
  REALM_TIERS,
  WORLDS,
  type Affiliation,
  type Gender,
  type RealmTier,
  type World,
} from '@daoyuan/content/character/domain';
import {
  galleryHasFemalePortrait,
  galleryHasSpecialPortrait,
  type GalleryCharacter,
  type GalleryOrderMode,
  type GalleryPackage,
  type GallerySource,
} from '@/features/gallery/gallery';
import { gallerySearchIdentity, gallerySourcePath } from '@/features/gallery/gallery-source';
import { useCatalogSearchSession } from '@/shared/search/CatalogSearchSessionProvider';
import { filterCharacters } from "./filter-characters";
import { normalizeSearchQuery } from '@daoyuan/search/query';
import { WORKSHOP_LIST_PACKAGE_PARAM } from '@daoyuan/content/wiki-dataset/routes';
import { buildGalleryFilterBackgroundSearch, GALLERY_FILTER_RESET, galleryFilterSearchParams, GALLERY_SEARCH_MODE_VALUES, mergeGalleryFilterSearch, type GalleryFilterValues } from '@/features/gallery/navigation/gallery-filter-search-params';
import type { ModalInteractionVariant } from '@/features/modal/navigation/ModalInteractionProvider';
import { useGallerySearchIndex } from "./use-gallery-search-index";
import { rankCatalogSearchItems } from '@daoyuan/search/ranking';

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
type GallerySearchMode = GalleryFilterValues['searchMode'];
type GalleryFilterSetKey = {
  [Key in keyof GalleryFilterValues]: GalleryFilterValues[Key] extends string[] ? Key : never;
}[keyof GalleryFilterValues];
type SetGalleryFilters = ReturnType<typeof useQueryStates<typeof galleryFilterSearchParams>>[1];

function useFilterSetSetter<T extends string>(key: GalleryFilterSetKey, setFilters: SetGalleryFilters) {
  return useCallback(
    (newValue: Set<T> | ((prev: Set<T>) => Set<T>)) => {
      void setFilters((previous) => {
        const nextSet = typeof newValue === 'function' ? newValue(new Set(previous[key] as T[])) : newValue;
        return { [key]: Array.from(nextSet) };
      });
    },
    [key, setFilters],
  );
}

function hasDefaultSearchSet<T extends string>(
  selected: Set<T>,
  defaultValue: readonly T[],
): boolean {
  return selected.size === defaultValue.length && defaultValue.every((value) => selected.has(value));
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
  const setGenders = useFilterSetSetter<Gender>('gender', setFilters);
  const setWorlds = useFilterSetSetter<World>('world', setFilters);
  const setRealms = useFilterSetSetter<RealmTier>('realm', setFilters);
  const setAffiliations = useFilterSetSetter<Affiliation>('affiliation', setFilters);
  const packageIds = useMemo(
    () => (packages.length < MIN_FILTERED_PACKAGES ? [] : packages.map(({ packageId }) => packageId)),
    [packages],
  );
  const setPackageIds = useCallback((selected: Set<string>) => {
    void setFilters({
      [WORKSHOP_LIST_PACKAGE_PARAM]: hasDefaultSearchSet(selected, packageIds)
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
  const effectiveGenders = useMemo(() => new Set(effectiveFilters.gender as Gender[]), [effectiveFilters.gender]);
  const effectiveWorlds = useMemo(() => new Set(effectiveFilters.world as World[]), [effectiveFilters.world]);
  const effectiveRealms = useMemo(() => new Set(effectiveFilters.realm as RealmTier[]), [effectiveFilters.realm]);
  const effectiveAffiliations = useMemo(
    () => new Set(effectiveFilters.affiliation as Affiliation[]),
    [effectiveFilters.affiliation],
  );
  const packageSelection = effectiveFilters[WORKSHOP_LIST_PACKAGE_PARAM];
  const effectivePackageIds = useMemo(
    () => selectedPackageIds(packageSelection, packageIds),
    [packageIds, packageSelection],
  );
  const effectiveFavoritesOnly = effectiveFilters.favorites;
  const effectiveOrderMode = effectiveFilters.sort;
  // A catalog that publishes no search of the gallery's source offers no search: a query is ignored.
  const searchable = useCatalogSearchSession(gallerySearchIdentity(source).sourceVersion) !== null;
  const normalizedQuery = normalizeSearchQuery(effectiveQuery);
  const searchActive = searchable && normalizedQuery.length > 0;
  const expectedEntryIds = useMemo(
    () => characters.map((character) => character.entryId),
    [characters],
  );
  const searchIndex = useGallerySearchIndex({
    source,
    expectedEntryIds,
    query: effectiveQuery,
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
        genders: effectiveGenders,
        worlds: effectiveWorlds,
        realms: effectiveRealms,
        affiliations: effectiveAffiliations,
        packageIds: packageIds.length === 0 ? null : effectivePackageIds,
        favoritesOnly: effectiveFavoritesOnly,
        favoriteIds: filterFavoriteIds,
      },
    )
  ), [
    effectiveAffiliations,
    effectiveFavoritesOnly,
    effectiveGenders,
    effectivePackageIds,
    packageIds,
    effectiveRealms,
    effectiveWorlds,
    filterFavoriteIds,
    searchedCharacters,
  ]);
  const activeFilterCount = useMemo(() => [
    searchActive,
    !hasDefaultSearchSet(effectiveGenders, GENDERS),
    !hasDefaultSearchSet(effectiveWorlds, WORLDS),
    !hasDefaultSearchSet(effectiveRealms, REALM_TIERS),
    !hasDefaultSearchSet(effectiveAffiliations, AFFILIATIONS),
    !hasDefaultSearchSet(effectivePackageIds, packageIds),
    effectiveFavoritesOnly,
  ].filter(Boolean).length, [
    effectiveAffiliations,
    effectiveFavoritesOnly,
    effectiveGenders,
    effectivePackageIds,
    packageIds,
    effectiveRealms,
    effectiveWorlds,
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
    genders: effectiveGenders,
    setGenders,
    worlds: effectiveWorlds,
    setWorlds,
    realms: effectiveRealms,
    setRealms,
    affiliations: effectiveAffiliations,
    setAffiliations,
    packageIds,
    selectedPackageIds: effectivePackageIds,
    setPackageIds,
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
