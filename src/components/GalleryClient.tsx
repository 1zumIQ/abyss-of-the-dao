'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryState, parseAsArrayOf, parseAsString, parseAsBoolean, debounce } from 'nuqs';
import { FilterPanel, VersionControl } from './FilterPanel';
import { EmptyState } from './StateViews';
import { VirtualizedCharacterGrid } from './VirtualizedCharacterGrid';
import { AFFILIATIONS, GENDERS, REALM_TIERS, WORLDS, type CharacterData, type CharacterRecord } from '../domain/character';
import { characterPath, versionPath } from '../domain/characterRoute';
import { filterCharacters } from '../domain/filterCharacters';
import { type VersionKey } from '../config/versions';
import { useUserPreferences } from './UserPreferencesProvider';

interface GalleryClientProps {
  initialData: CharacterData;
  initialVersion: VersionKey;
  initialShareToastMessage?: string;
}

function useQueryStateSet<T extends string>(
  key: string,
  defaultValue: readonly T[]
) {
  const [arrayValue, setArrayValue] = useQueryState(
    key,
    parseAsArrayOf(parseAsString)
      .withDefault(defaultValue as T[])
      .withOptions({ history: 'replace', shallow: true })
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
    [setArrayValue, defaultValue]
  );

  return [setValue, setSet] as const;
}

export function GalleryClient({ initialData, initialVersion, initialShareToastMessage }: GalleryClientProps) {
  const router = useRouter();
  const { favoriteNames, toggleFavorite, setDefaultVersion } = useUserPreferences();
  const [query, setQuery] = useQueryState('q', {
    defaultValue: '',
    history: 'replace',
    shallow: false,
    limitUrlUpdates: debounce(300),
  });
  const [genders, setGenders] = useQueryStateSet('gender', GENDERS);
  const [worlds, setWorlds] = useQueryStateSet('world', WORLDS);
  const [realms, setRealms] = useQueryStateSet('realm', REALM_TIERS);
  const [affiliations, setAffiliations] = useQueryStateSet('affiliation', AFFILIATIONS);
  const [favoritesOnly, setFavoritesOnly] = useQueryState(
    'favorites',
    parseAsBoolean.withDefault(false).withOptions({ history: 'replace', shallow: true })
  );
  const [shareToastMessage, setShareToastMessage] = useState(initialShareToastMessage ?? '');
  const version = initialVersion;
  const data = initialData;

  useEffect(() => {
    if (!shareToastMessage) return;

    const timeout = window.setTimeout(() => setShareToastMessage(''), 2400);
    return () => window.clearTimeout(timeout);
  }, [shareToastMessage]);

  const filtered = useMemo(() => {
    return filterCharacters(data.characters, {
      query,
      genders,
      worlds,
      realms,
      affiliations,
      favoritesOnly,
      favoriteNames,
    });
  }, [data, favoriteNames, favoritesOnly, genders, query, realms, affiliations, worlds]);

  const selectCharacter = useCallback((character: CharacterRecord) => {
    const path = characterPath(version, character.name);
    const search = window.location.search;
    router.push(`${path}${search}` as typeof path, { scroll: false });
  }, [router, version]);

  const resetFilters = useCallback(() => {
    setQuery('');
    setGenders(new Set(GENDERS));
    setWorlds(new Set(WORLDS));
    setRealms(new Set(REALM_TIERS));
    setAffiliations(new Set(AFFILIATIONS));
    setFavoritesOnly(false);
  }, [setQuery, setGenders, setWorlds, setRealms, setAffiliations, setFavoritesOnly]);

  const changeVersion = useCallback((nextVersion: VersionKey) => {
    if (nextVersion === version) return;
    setDefaultVersion(nextVersion);
    router.push(versionPath(nextVersion));
  }, [router, setDefaultVersion, version]);

  return (
    <main className="l-app-shell">
      <header className="c-page-header">
        <div className="c-page-header__copy">
          <h1>《道渊》人物小全</h1>
        </div>
        <div className="c-page-header__version-control">
          <VersionControl version={version} onVersionChange={changeVersion} />
        </div>
      </header>

      <div className="l-content-layout">
        <FilterPanel
          query={query}
          onQueryChange={setQuery}
          genders={genders}
          onGendersChange={setGenders}
          worlds={worlds}
          onWorldsChange={setWorlds}
          realms={realms}
          onRealmsChange={setRealms}
          affiliations={affiliations}
          onAffiliationsChange={setAffiliations}
          favoritesOnly={favoritesOnly}
          onFavoritesOnlyChange={setFavoritesOnly}
          version={version}
          onVersionChange={changeVersion}
          totalCount={data.characters.length}
          resultCount={filtered.length}
          onResetFilters={resetFilters}
        />

        <div className="l-results-panel">
          {filtered.length === 0 ? (
            <EmptyState />
          ) : (
            <VirtualizedCharacterGrid
              characters={filtered}
              version={version}
              favoriteNames={favoriteNames}
              onToggleFavorite={toggleFavorite}
              onOpen={selectCharacter}
            />
          )}
        </div>
      </div>

      {shareToastMessage ? (
        <div role="status" className="c-share-toast">
          {shareToastMessage}
        </div>
      ) : null}
    </main>
  );
}
