'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { BookOpen, History } from 'lucide-react';
import { FilterPanel, VersionControl } from './FilterPanel';
import { EmptyState } from './StateViews';
import { GalleryLoadingState } from './LoadingViews';
import { VirtualizedCharacterGrid } from './VirtualizedCharacterGrid';
import { type CharacterData } from '../domain/character';
import { versionPath } from '../domain/characterRoute';
import { loreIndexPath } from '../domain/loreRoute';
import { type VersionKey } from '../config/versions';
import { useUserPreferences } from './UserPreferencesProvider';
import { useModalInteraction } from './ModalInteractionProvider';
import { IntentPrefetchLink } from './IntentPrefetchLink';
import { useGalleryFilters } from './gallery/useGalleryFilters';
import { useGalleryModalOpening } from './gallery/useGalleryModalOpening';
import { useSharePendingModalTarget } from './gallery/useSharePendingModalTarget';

interface GalleryClientProps {
  initialData: CharacterData;
  initialVersion: VersionKey;
  initialShareToastMessage?: string;
}

export function GalleryClient({ initialData, initialVersion, initialShareToastMessage }: GalleryClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentSearch = searchParams.toString();
  const fromHome = searchParams.get('fromHome');
  const { state: modalInteraction } = useModalInteraction();
  const {
    favoriteNames,
    toggleFavorite,
    defaultVersion,
    defaultPortraitVariant,
    isVersionHydrated,
    setDefaultVersion,
    setDefaultPortraitVariant,
  } = useUserPreferences();
  const [shareToastMessage, setShareToastMessage] = useState(initialShareToastMessage ?? '');
  const version = initialVersion;
  const data = initialData;
  const {
    query,
    setQuery,
    genders,
    setGenders,
    worlds,
    setWorlds,
    realms,
    setRealms,
    affiliations,
    setAffiliations,
    favoritesOnly,
    setFavoritesOnly,
    filtered,
    hasPortraitVariants,
    galleryBackgroundSearch,
    resetFilters,
  } = useGalleryFilters({
    characters: data.characters,
    favoriteNames,
    pathname,
    currentSearch,
    version,
    modalVariant: modalInteraction.variant,
    modalBackgroundSearch: modalInteraction.backgroundSearch,
  });
  const {
    modalNavigationEntries,
    getGalleryModalRouteScope,
    selectCharacter,
    buildCharacterRouteTarget,
    prefetchCharacterRoute,
  } = useGalleryModalOpening({
    version,
    filteredCharacters: filtered,
    defaultPortraitVariant,
    galleryBackgroundSearch,
  });

  useSharePendingModalTarget({
    version,
    characters: data.characters,
    modalNavigationEntries,
    getGalleryModalRouteScope,
  });

  useEffect(() => {
    if (fromHome === 'true') {
      const params = new URLSearchParams(window.location.search);
      params.delete('fromHome');
      const search = params.toString();

      if (defaultVersion !== version) {
        const path = versionPath(defaultVersion);
        router.replace(search ? `${path}?${search}` : path);
      } else {
        const cleanPath = `${window.location.pathname}${search ? `?${search}` : ''}`;
        window.history.replaceState(null, '', cleanPath);
      }
    }
  }, [fromHome, defaultVersion, version, router]);

  useEffect(() => {
    if (!shareToastMessage) return;

    const timeout = window.setTimeout(() => setShareToastMessage(''), 2400);
    return () => window.clearTimeout(timeout);
  }, [shareToastMessage]);

  const changeVersion = useCallback((nextVersion: VersionKey) => {
    if (nextVersion === version) return;
    setDefaultVersion(nextVersion);
    router.push(versionPath(nextVersion));
  }, [router, setDefaultVersion, version]);

  if (fromHome === 'true' && (!isVersionHydrated || defaultVersion !== version)) {
    return <GalleryLoadingState />;
  }

  return (
    <main className="l-app-shell">
      <header className="c-page-header">
        <div className="c-page-header__copy">
          <h1>《道渊》人物小全</h1>
        </div>
        <div className="c-page-header__version-control">
          <IntentPrefetchLink href={loreIndexPath(version) as import('next').Route} className="c-page-header__utility-link" title="设定集" aria-label="设定集">
            <BookOpen className="h-4.5 w-4.5" />
          </IntentPrefetchLink>
          <IntentPrefetchLink href="/changelog" className="c-page-header__utility-link" title="更新日志" aria-label="更新日志">
            <History className="h-4.5 w-4.5" />
          </IntentPrefetchLink>
          <div className="c-page-header__version-select-wrapper">
            <VersionControl version={version} onVersionChange={changeVersion} />
          </div>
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
          defaultPortraitVariant={defaultPortraitVariant}
          onDefaultPortraitVariantChange={setDefaultPortraitVariant}
          hasPortraitVariants={hasPortraitVariants}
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
              onPrefetch={prefetchCharacterRoute}
              portraitVariant={defaultPortraitVariant}
              getRouteTarget={buildCharacterRouteTarget}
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
