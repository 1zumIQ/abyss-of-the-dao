'use client';

import { useCallback, useMemo } from 'react';
import { parseAsArrayOf, parseAsBoolean, parseAsString, parseAsStringLiteral, throttle, useQueryState } from 'nuqs';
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
  GALLERY_ORDER_MODES,
  galleryHasFemalePortrait,
  galleryHasSpecialPortrait,
  type GalleryCharacter,
  type GalleryOrderMode,
} from '@/modules/catalog/gallery/contracts';
import { versionPath } from '@daoyuan/catalog/versioning/normalization';
import { filterCharacters } from './filter-characters';
import { normalizeSearchQuery } from '@daoyuan/search/query';
import { buildGalleryModalBackgroundSearch } from '@/modules/catalog/gallery/modal-opening';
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

export const GALLERY_SEARCH_MODES = [
  { value: 'keywords', label: 'keywordSearch', description: 'keywordSearchDescription' },
  { value: 'fulltext', label: 'fullTextSearch', description: 'fullTextSearchDescription' },
] as const;
type GallerySearchMode = (typeof GALLERY_SEARCH_MODES)[number]['value'];

function useQueryStateSet<T extends string>(
  key: string,
  defaultValue: readonly T[],
) {
  const [arrayValue, setArrayValue] = useQueryState(
    key,
    parseAsArrayOf(parseAsString)
      .withDefault(defaultValue as T[])
      .withOptions({ history: 'replace', shallow: true }),
  );

  const setValue = useMemo(() => new Set(arrayValue as T[]), [arrayValue]);

  const setSet = useCallback(
    (newValue: Set<T> | ((prev: Set<T>) => Set<T>)) => {
      void setArrayValue((prevArray) => {
        const prevSet = new Set(prevArray as T[]);
        const nextSet = typeof newValue === 'function' ? newValue(prevSet) : newValue;

        const isDefault =
          nextSet.size === defaultValue.length &&
          defaultValue.every((val) => nextSet.has(val));

        if (isDefault) {
          return null;
        }
        return Array.from(nextSet);
      });
    },
    [setArrayValue, defaultValue],
  );

  return [setValue, setSet] as const;
}

function canReadGallerySearchFromPath(currentPath: string, version: VersionKey): boolean {
  const galleryPath = versionPath(version);
  return currentPath === galleryPath || isRootModalSlotPath(currentPath);
}

function readPreservedSearchString(params: URLSearchParams | null, key: string): string | undefined {
  if (!params?.has(key)) return undefined;
  return params.get(key) ?? '';
}

function readPreservedSearchSet<T extends string>(
  params: URLSearchParams | null,
  key: string,
  allowedValues: readonly T[],
): Set<T> | undefined {
  if (!params?.has(key)) return undefined;

  const allowed = new Set<string>(allowedValues);
  return new Set(params.getAll(key)
    .flatMap((value) => value.split(','))
    .filter((value): value is T => allowed.has(value)));
}

function readPreservedSearchBoolean(params: URLSearchParams | null, key: string): boolean | undefined {
  if (!params?.has(key)) return undefined;
  return params.get(key) === 'true';
}

function readPreservedOrderMode(params: URLSearchParams | null): GalleryOrderMode | undefined {
  if (!params?.has('sort')) return undefined;
  const value = params.get('sort');
  return value === 'legacy' || value === 'ranked' ? value : 'discovery';
}

function hasDefaultSearchSet<T extends string>(
  selected: Set<T>,
  defaultValue: readonly T[],
): boolean {
  return selected.size === defaultValue.length && defaultValue.every((value) => selected.has(value));
}

function appendNonDefaultSearchSet<T extends string>(
  params: URLSearchParams,
  key: string,
  selected: Set<T>,
  defaultValue: readonly T[],
) {
  if (hasDefaultSearchSet(selected, defaultValue)) return;

  const defaultValueSet = new Set(defaultValue);
  const selectedValues = [
    ...defaultValue.filter((value) => selected.has(value)),
    ...Array.from(selected).filter((value) => !defaultValueSet.has(value)),
  ];

  for (const value of selectedValues) {
    params.append(key, value);
  }
}

function buildGalleryBackgroundSearchFromFilters({
  query,
  searchMode,
  genders,
  worlds,
  realms,
  affiliations,
  favoritesOnly,
  orderMode,
}: {
  query: string;
  searchMode: GallerySearchMode;
  genders: Set<Gender>;
  worlds: Set<World>;
  realms: Set<RealmTier>;
  affiliations: Set<Affiliation>;
  favoritesOnly: boolean;
  orderMode: GalleryOrderMode;
}): string | undefined {
  const params = new URLSearchParams();

  if (query) params.set('q', query);
  if (searchMode !== 'keywords') params.set('searchMode', searchMode);
  appendNonDefaultSearchSet(params, 'gender', genders, GENDERS);
  appendNonDefaultSearchSet(params, 'world', worlds, WORLDS);
  appendNonDefaultSearchSet(params, 'realm', realms, REALM_TIERS);
  appendNonDefaultSearchSet(params, 'affiliation', affiliations, AFFILIATIONS);
  if (favoritesOnly) params.set('favorites', 'true');
  if (orderMode !== 'discovery') params.set('sort', orderMode);

  return buildGalleryModalBackgroundSearch(params);
}

function buildGalleryBackgroundSearchAfterFilterReset(
  orderMode: GalleryOrderMode,
  searchMode: GallerySearchMode,
): string | undefined {
  if (orderMode === 'discovery' && searchMode === 'keywords') return undefined;

  const params = new URLSearchParams();
  if (orderMode !== 'discovery') params.set('sort', orderMode);
  if (searchMode !== 'keywords') params.set('searchMode', searchMode);
  return buildGalleryModalBackgroundSearch(params);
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
  const [query, setQueryState] = useQueryState('q', {
    defaultValue: '',
    history: 'replace',
    shallow: true,
    limitUrlUpdates: QUERY_URL_UPDATES,
  });
  const [genders, setGenders] = useQueryStateSet('gender', GENDERS);
  const [searchMode, setSearchModeState] = useQueryState('searchMode',
    parseAsStringLiteral(GALLERY_SEARCH_MODES.map((mode) => mode.value)).withDefault('keywords'));
  const setSearchMode = useCallback((mode: GallerySearchMode) => { void setSearchModeState(mode); }, [setSearchModeState]);
  const [worlds, setWorlds] = useQueryStateSet('world', WORLDS);
  const [realms, setRealms] = useQueryStateSet('realm', REALM_TIERS);
  const [affiliations, setAffiliations] = useQueryStateSet('affiliation', AFFILIATIONS);
  const [favoritesOnly, setFavoritesOnlyState] = useQueryState(
    'favorites',
    parseAsBoolean.withDefault(false).withOptions({ history: 'replace', shallow: true }),
  );
  const [orderMode, setOrderMode] = useQueryState(
    'sort',
    parseAsStringLiteral(GALLERY_ORDER_MODES)
      .withDefault('discovery')
      .withOptions({ history: 'replace', shallow: true }),
  );
  const setQuery = useCallback((value: string) => {
    void setQueryState(value);
  }, [setQueryState]);
  const setFavoritesOnly = useCallback((value: boolean) => {
    void setFavoritesOnlyState(value);
  }, [setFavoritesOnlyState]);

  const canReadCurrentGallerySearch = canReadGallerySearchFromPath(pathname, version);
  const currentGalleryBackgroundSearch = useMemo(() => buildGalleryBackgroundSearchFromFilters({
    query,
    searchMode,
    genders,
    worlds,
    realms,
    affiliations,
    favoritesOnly,
    orderMode,
  }), [affiliations, favoritesOnly, genders, orderMode, query, realms, searchMode, worlds]);
  const backgroundSearchSource = useMemo(() => (
    canReadCurrentGallerySearch
      ? currentGalleryBackgroundSearch
      : modalBackgroundSearch
  ), [canReadCurrentGallerySearch, currentGalleryBackgroundSearch, modalBackgroundSearch]);
  const preservedBackgroundSearchParams = useMemo(() => {
    if (modalVariant !== 'gallery') return null;
    if (canReadCurrentGallerySearch) return null;
    if (!backgroundSearchSource) return null;
    return new URLSearchParams(backgroundSearchSource);
  }, [backgroundSearchSource, canReadCurrentGallerySearch, modalVariant]);
  const preservedFilters = useMemo(() => ({
    query: readPreservedSearchString(preservedBackgroundSearchParams, 'q'),
    genders: readPreservedSearchSet(preservedBackgroundSearchParams, 'gender', GENDERS),
    worlds: readPreservedSearchSet(preservedBackgroundSearchParams, 'world', WORLDS),
    realms: readPreservedSearchSet(preservedBackgroundSearchParams, 'realm', REALM_TIERS),
    affiliations: readPreservedSearchSet(preservedBackgroundSearchParams, 'affiliation', AFFILIATIONS),
    favoritesOnly: readPreservedSearchBoolean(preservedBackgroundSearchParams, 'favorites'),
    orderMode: readPreservedOrderMode(preservedBackgroundSearchParams),
  }), [preservedBackgroundSearchParams]);

  const effectiveQuery = preservedFilters.query ?? query;
  const effectiveSearchMode = preservedBackgroundSearchParams
    ? preservedBackgroundSearchParams.get('searchMode') === 'fulltext' ? 'fulltext' : 'keywords'
    : searchMode;
  const effectiveGenders = preservedFilters.genders ?? genders;
  const effectiveWorlds = preservedFilters.worlds ?? worlds;
  const effectiveRealms = preservedFilters.realms ?? realms;
  const effectiveAffiliations = preservedFilters.affiliations ?? affiliations;
  const effectiveFavoritesOnly = preservedFilters.favoritesOnly ?? favoritesOnly;
  const effectiveOrderMode = preservedFilters.orderMode ?? orderMode;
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
  const searchedCharacters = useMemo(
    () => searchIndex.state.status === 'ready'
      ? rankCatalogSearchItems(
        characters,
        searchIndex.state.hits,
        (character) => `character:${character.id}`,
      )
      : characters,
    [characters, searchIndex.state],
  );
  const galleryBackgroundSearch = useMemo(() => buildGalleryBackgroundSearchFromFilters({
    query: effectiveQuery,
    searchMode: effectiveSearchMode,
    genders: effectiveGenders,
    worlds: effectiveWorlds,
    realms: effectiveRealms,
    affiliations: effectiveAffiliations,
    favoritesOnly: effectiveFavoritesOnly,
    orderMode: effectiveOrderMode,
  }), [
    effectiveAffiliations,
    effectiveFavoritesOnly,
    effectiveGenders,
    effectiveOrderMode,
    effectiveQuery,
    effectiveSearchMode,
    effectiveRealms,
    effectiveWorlds,
  ]);
  const candidates = useMemo(() => (
    filterCharacters(
      searchedCharacters,
      {
        query: effectiveQuery,
        genders: effectiveGenders,
        worlds: effectiveWorlds,
        realms: effectiveRealms,
        affiliations: effectiveAffiliations,
        favoritesOnly: effectiveFavoritesOnly,
        favoriteNames,
      },
    )
  ), [
    effectiveAffiliations,
    effectiveFavoritesOnly,
    effectiveGenders,
    effectiveQuery,
    effectiveRealms,
    effectiveWorlds,
    favoriteNames,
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
      buildGalleryBackgroundSearchAfterFilterReset(effectiveOrderMode, effectiveSearchMode),
    );
    void setQueryState('', { limitUrlUpdates: RESET_QUERY_URL_UPDATES });
    setGenders(new Set(GENDERS));
    setWorlds(new Set(WORLDS));
    setRealms(new Set(REALM_TIERS));
    setAffiliations(new Set(AFFILIATIONS));
    void setFavoritesOnlyState(false);
  }, [
    effectiveOrderMode,
    effectiveSearchMode,
    onResetModalBackgroundFilters,
    setAffiliations,
    setFavoritesOnlyState,
    setGenders,
    setQueryState,
    setRealms,
    setWorlds,
  ]);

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
