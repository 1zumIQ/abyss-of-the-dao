'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CharacterCard } from './CharacterCard';
import { FilterPanel, VersionControl } from './FilterPanel';
import { EmptyState } from './StateViews';
import { AFFILIATIONS, GENDERS, REALM_TIERS, WORLDS, type Affiliation, type CharacterData, type CharacterRecord, type Gender, type RealmTier, type World } from '../domain/character';
import { characterPath, versionPath } from '../domain/characterRoute';
import { filterCharacters } from '../domain/filterCharacters';
import { type VersionKey } from '../config/versions';
import { ShareLandingController } from './ShareLandingController';
import { useUserPreferences } from './UserPreferencesProvider';

interface GalleryClientProps {
  initialData: CharacterData;
  initialVersion: VersionKey;
}

export function GalleryClient({ initialData, initialVersion }: GalleryClientProps) {
  const router = useRouter();
  const { favoriteNames, toggleFavorite, setDefaultVersion } = useUserPreferences();
  const [query, setQuery] = useState('');
  const [genders, setGenders] = useState<Set<Gender>>(() => new Set(GENDERS));
  const [worlds, setWorlds] = useState<Set<World>>(() => new Set(WORLDS));
  const [realms, setRealms] = useState<Set<RealmTier>>(() => new Set(REALM_TIERS));
  const [affiliations, setAffiliations] = useState<Set<Affiliation>>(() => new Set(AFFILIATIONS));
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [shareToastMessage, setShareToastMessage] = useState('');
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

  function selectCharacter(character: CharacterRecord) {
    router.push(characterPath(version, character.name));
  }

  function resetFilters() {
    setQuery('');
    setGenders(new Set(GENDERS));
    setWorlds(new Set(WORLDS));
    setRealms(new Set(REALM_TIERS));
    setAffiliations(new Set(AFFILIATIONS));
    setFavoritesOnly(false);
  }

  function changeVersion(nextVersion: VersionKey) {
    if (nextVersion === version) return;
    setDefaultVersion(nextVersion);
    router.push(versionPath(nextVersion));
  }

  return (
    <main className="l-app-shell">
      <ShareLandingController onToast={setShareToastMessage} />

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
            <section className="l-character-grid" aria-label="人物列表">
              {filtered.map((character) => (
                <CharacterCard
                  key={character.id}
                  character={character}
                  version={version}
                  favorite={favoriteNames.has(character.name)}
                  onToggleFavorite={toggleFavorite}
                  onOpen={selectCharacter}
                />
              ))}
            </section>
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
