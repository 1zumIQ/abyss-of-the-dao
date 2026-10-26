'use client';

import { useCallback, useMemo } from 'react';
import { throttle, useQueryStates } from 'nuqs';
import type { VersionKey } from '@daoyuan/catalog/versioning/policy';
import {
  AFFILIATIONS,
  GENDERS,
  REALM_TIERS,
  WORLDS,
  type Affiliation,
  type Gender,
  type RealmTier,
  type World,
} from '@daoyuan/catalog/character/domain';
import {
  galleryHasFemalePortrait,
  galleryHasSpecialPortrait,
  type GalleryCharacter,
  type GalleryOrderMode,
} from '@/modules/catalog/gallery/contracts';
import { versionPath } from '@daoyuan/catalog/versioning/normalization';
import { filterCharacters } from './filter-characters';
import { normalizeSearchQuery } from '@daoyuan/search/query';
import {
  buildGalleryFilterBackgroundSearch,
  GALLERY_FILTER_RESET,
  galleryFilterSearchParams,
  GALLERY_SEARCH_MODE_VALUES,
  mergeGalleryFilterSearch,
  type GalleryFilterValues,
} from '@/modules/catalog/gallery/modal-opening';
import type { ModalInteractionVariant } from '@/modules/catalog/modal/client/ModalInteractionProvider';
import { isRootModalSlotPath } from '@/modules/catalog/modal/routes';
import { useGallerySearchIndex } from './use-gallery-search-index';
import { rankCatalogSearchItems } from '@/modules/catalog/search/core/ranking';

type UseGalleryFiltersInput = {
  characters: GalleryCharacter[];
  favoriteNames: Set<string>;
  pathname: string;
  version: VersionKey;
  generatedAt: string;
  modalVariant: ModalInteractionVariant;
  modalBackgroundSearch?: string;
  onResetModalBackgroundFilters?: (remainingSearch?: string) => void;
};

const QUERY_URL_UPDATES = throttle(300);
const RESET_QUERY_URL_UPDATES = throttle(50);
const NO_FAVORITES: ReadonlySet<string> = new Set();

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

function canReadGallerySearchFromPath(currentPath: string, version: VersionKey): boolean {
  const galleryPath = versionPath(version);
  return currentPath === galleryPath || isRootModalSlotPath(currentPath);
}

function hasDefaultSearchSet<T extends string>(
  selected: Set<T>,
  defaultValue: readonly T[],
): boolean {
  return selected.size === defaultValue.length && defaultValue.every((value) => selected.has(value));
}

export function useGalleryFilters({
  characters,
  favoriteNames,
  pathname,
  version,
  generatedAt,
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

  // Off the Gallery URL, an open Gallery modal keeps the filters it was opened with.
  const preservedBackgroundSearch = modalVariant === 'gallery' && !canReadGallerySearchFromPath(pathname, version)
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
  const effectiveFavoritesOnly = effectiveFilters.favorites;
  const effectiveOrderMode = effectiveFilters.sort;
  const normalizedQuery = normalizeSearchQuery(effectiveQuery);
  const searchActive = normalizedQuery.length > 0;
  const expectedCharacterIds = useMemo(
    () => characters.map((character) => character.id),
    [characters],
  );
  const searchIndex = useGallerySearchIndex({
    version,
    generatedAt,
    expectedCharacterIds,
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
        (character) => `character:${character.id}`,
      )
      : characters,
    [characters, searchHits],
  );
  const galleryBackgroundSearch = useMemo(
    () => buildGalleryFilterBackgroundSearch(effectiveFilters),
    [effectiveFilters],
  );
  const filterFavoriteNames = effectiveFavoritesOnly ? favoriteNames : NO_FAVORITES;
  const candidates = useMemo(() => (
    filterCharacters(
      searchedCharacters,
      {
        genders: effectiveGenders,
        worlds: effectiveWorlds,
        realms: effectiveRealms,
        affiliations: effectiveAffiliations,
        favoritesOnly: effectiveFavoritesOnly,
        favoriteNames: filterFavoriteNames,
      },
    )
  ), [
    effectiveAffiliations,
    effectiveFavoritesOnly,
    effectiveGenders,
    effectiveRealms,
    effectiveWorlds,
    filterFavoriteNames,
    searchedCharacters,
  ]);
  const activeFilterCount = useMemo(() => [
    searchActive,
    !hasDefaultSearchSet(effectiveGenders, GENDERS),
    !hasDefaultSearchSet(effectiveWorlds, WORLDS),
    !hasDefaultSearchSet(effectiveRealms, REALM_TIERS),
    !hasDefaultSearchSet(effectiveAffiliations, AFFILIATIONS),
    effectiveFavoritesOnly,
  ].filter(Boolean).length, [
    effectiveAffiliations,
    effectiveFavoritesOnly,
    effectiveGenders,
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
