'use client';

import { useCallback, useMemo } from 'react';
import { parseAsArrayOf, parseAsBoolean, parseAsString, parseAsStringLiteral, throttle, useQueryState } from 'nuqs';
import { type VersionKey } from '../../config/versions';
import {
  AFFILIATIONS,
  GENDERS,
  REALM_TIERS,
  WORLDS,
  hasFemalePortraitVariant,
  type Affiliation,
  type CharacterRecord,
  type Gender,
  type RealmTier,
  type World,
} from '../../domain/character';
import { versionPath } from '../../domain/characterRoute';
import { selectCharacters, type CharacterSortMode } from '../../domain/filterCharacters';
import { buildGalleryModalBackgroundSearch } from '../../navigation/modalRouteTargets';
import type { ApplauseWeeklyRankingSnapshot } from '../../applause/client-store-contract';
import type { ModalInteractionVariant } from '../ModalInteractionProvider';

type UseGalleryFiltersInput = {
  characters: CharacterRecord[];
  favoriteNames: Set<string>;
  pathname: string;
  version: VersionKey;
  modalVariant: ModalInteractionVariant;
  modalBackgroundSearch?: string;
  weeklyRanking: ApplauseWeeklyRankingSnapshot;
  onResetModalBackgroundSearch?: () => void;
};

const QUERY_URL_UPDATES = throttle(300);
const RESET_QUERY_URL_UPDATES = throttle(50);
const GALLERY_SORT_MODES = ['default', 'weekly'] as const satisfies readonly CharacterSortMode[];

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
  return currentPath === galleryPath || currentPath.startsWith(`${galleryPath}/modal/`);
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

function readPreservedSortMode(params: URLSearchParams | null): CharacterSortMode | undefined {
  if (!params?.has('sort')) return undefined;
  return params.get('sort') === 'weekly' ? 'weekly' : 'default';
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
  genders,
  worlds,
  realms,
  affiliations,
  favoritesOnly,
  sortMode,
}: {
  query: string;
  genders: Set<Gender>;
  worlds: Set<World>;
  realms: Set<RealmTier>;
  affiliations: Set<Affiliation>;
  favoritesOnly: boolean;
  sortMode: CharacterSortMode;
}): string | undefined {
  const params = new URLSearchParams();

  if (query) params.set('q', query);
  appendNonDefaultSearchSet(params, 'gender', genders, GENDERS);
  appendNonDefaultSearchSet(params, 'world', worlds, WORLDS);
  appendNonDefaultSearchSet(params, 'realm', realms, REALM_TIERS);
  appendNonDefaultSearchSet(params, 'affiliation', affiliations, AFFILIATIONS);
  if (favoritesOnly) params.set('favorites', 'true');
  if (sortMode === 'weekly') params.set('sort', 'weekly');

  return buildGalleryModalBackgroundSearch(params);
}

export function useGalleryFilters({
  characters,
  favoriteNames,
  pathname,
  version,
  modalVariant,
  modalBackgroundSearch,
  weeklyRanking,
  onResetModalBackgroundSearch,
}: UseGalleryFiltersInput) {
  const [query, setQuery] = useQueryState('q', {
    defaultValue: '',
    history: 'replace',
    shallow: true,
    limitUrlUpdates: QUERY_URL_UPDATES,
  });
  const [genders, setGenders] = useQueryStateSet('gender', GENDERS);
  const [worlds, setWorlds] = useQueryStateSet('world', WORLDS);
  const [realms, setRealms] = useQueryStateSet('realm', REALM_TIERS);
  const [affiliations, setAffiliations] = useQueryStateSet('affiliation', AFFILIATIONS);
  const [favoritesOnly, setFavoritesOnly] = useQueryState(
    'favorites',
    parseAsBoolean.withDefault(false).withOptions({ history: 'replace', shallow: true }),
  );
  const [sortMode, setSortMode] = useQueryState(
    'sort',
    parseAsStringLiteral(GALLERY_SORT_MODES)
      .withDefault('default')
      .withOptions({ history: 'replace', shallow: true }),
  );

  const canReadCurrentGallerySearch = canReadGallerySearchFromPath(pathname, version);
  const currentGalleryBackgroundSearch = useMemo(() => buildGalleryBackgroundSearchFromFilters({
    query,
    genders,
    worlds,
    realms,
    affiliations,
    favoritesOnly,
    sortMode,
  }), [affiliations, favoritesOnly, genders, query, realms, sortMode, worlds]);
  const galleryBackgroundSearch = useMemo(() => (
    canReadCurrentGallerySearch
      ? currentGalleryBackgroundSearch
      : modalBackgroundSearch
  ), [canReadCurrentGallerySearch, currentGalleryBackgroundSearch, modalBackgroundSearch]);
  const preservedBackgroundSearchParams = useMemo(() => {
    if (modalVariant !== 'gallery') return null;
    if (canReadCurrentGallerySearch) return null;
    if (!galleryBackgroundSearch) return null;
    return new URLSearchParams(galleryBackgroundSearch);
  }, [canReadCurrentGallerySearch, galleryBackgroundSearch, modalVariant]);
  const preservedFilters = useMemo(() => ({
    query: readPreservedSearchString(preservedBackgroundSearchParams, 'q'),
    genders: readPreservedSearchSet(preservedBackgroundSearchParams, 'gender', GENDERS),
    worlds: readPreservedSearchSet(preservedBackgroundSearchParams, 'world', WORLDS),
    realms: readPreservedSearchSet(preservedBackgroundSearchParams, 'realm', REALM_TIERS),
    affiliations: readPreservedSearchSet(preservedBackgroundSearchParams, 'affiliation', AFFILIATIONS),
    favoritesOnly: readPreservedSearchBoolean(preservedBackgroundSearchParams, 'favorites'),
    sortMode: readPreservedSortMode(preservedBackgroundSearchParams),
  }), [preservedBackgroundSearchParams]);

  const effectiveQuery = preservedFilters.query ?? query;
  const effectiveGenders = preservedFilters.genders ?? genders;
  const effectiveWorlds = preservedFilters.worlds ?? worlds;
  const effectiveRealms = preservedFilters.realms ?? realms;
  const effectiveAffiliations = preservedFilters.affiliations ?? affiliations;
  const effectiveFavoritesOnly = preservedFilters.favoritesOnly ?? favoritesOnly;
  const effectiveSortMode = preservedFilters.sortMode ?? sortMode;
  const appliedSortMode = effectiveSortMode === 'weekly' && weeklyRanking.state === 'ready' && weeklyRanking.counts
    ? 'weekly'
    : 'default';
  const filtered = useMemo(() => selectCharacters(characters, {
    query: effectiveQuery,
    genders: effectiveGenders,
    worlds: effectiveWorlds,
    realms: effectiveRealms,
    affiliations: effectiveAffiliations,
    favoritesOnly: effectiveFavoritesOnly,
    favoriteNames,
  }, {
    mode: appliedSortMode,
    weeklyCounts: appliedSortMode === 'weekly' ? weeklyRanking.counts : undefined,
  }), [
    appliedSortMode,
    characters,
    effectiveAffiliations,
    effectiveFavoritesOnly,
    effectiveGenders,
    effectiveQuery,
    effectiveRealms,
    effectiveWorlds,
    favoriteNames,
    weeklyRanking.counts,
  ]);
  const hasPortraitVariants = useMemo(() => characters.some(hasFemalePortraitVariant), [characters]);

  const resetFilters = useCallback(() => {
    onResetModalBackgroundSearch?.();
    void setQuery('', { limitUrlUpdates: RESET_QUERY_URL_UPDATES });
    setGenders(new Set(GENDERS));
    setWorlds(new Set(WORLDS));
    setRealms(new Set(REALM_TIERS));
    setAffiliations(new Set(AFFILIATIONS));
    setFavoritesOnly(false);
    setSortMode('default');
  }, [
    onResetModalBackgroundSearch,
    setAffiliations,
    setFavoritesOnly,
    setGenders,
    setQuery,
    setRealms,
    setSortMode,
    setWorlds,
  ]);

  return {
    query: effectiveQuery,
    setQuery,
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
    sortMode: effectiveSortMode,
    setSortMode,
    weeklySortState: weeklyRanking.state,
    filtered,
    hasPortraitVariants,
    galleryBackgroundSearch,
    resetFilters,
  };
}
