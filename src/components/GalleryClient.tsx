'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { BookOpen, History, Menu, Settings, Sparkles, X } from 'lucide-react';
import { ActionDrawer } from './ActionDrawer';
import { FilterPanel, VersionControl } from './FilterPanel';
import { EmptyState } from './StateViews';
import { GalleryLoadingState } from './LoadingViews';
import { VirtualizedCharacterGrid } from './VirtualizedCharacterGrid';
import { type CharacterData } from '@/modules/catalog/character/domain';
import { PUBLISHED_VERSION_KEYS, versionPath } from '@/modules/catalog/versioning';
import { fortuneIndexPath } from '@/modules/catalog/fortune/routes';
import { loreIndexPath } from '@/modules/catalog/lore/routes';
import { type VersionKey } from '@/modules/catalog/versioning';
import { useUserPreferences } from './UserPreferencesProvider';
import { useModalInteraction } from './ModalInteractionProvider';
import { useRouteModalCoordinator } from './RouteModalCoordinator';
import { IntentPrefetchLink } from './IntentPrefetchLink';
import { useGalleryFilters } from './gallery/useGalleryFilters';
import { useGalleryOrdering } from './gallery/useGalleryOrdering';
import { useGalleryModalOpening } from './gallery/useGalleryModalOpening';
import { useSharePendingModalTarget } from './gallery/useSharePendingModalTarget';
import { useApplauseStore, useApplauseWeeklyConsumer } from '@/modules/catalog/applause/client';
import { ApplauseCoreBoundary } from '@/modules/catalog/applause/client';
import { useAuth } from '@/modules/auth/client';
import { useToast } from './ToastProvider';

interface GalleryClientProps {
  initialData: CharacterData;
  initialVersion: VersionKey;
  initialShareToastMessage?: string;
}

const unavailableTopNoticeWeeksByDocument = new WeakMap<Document, Set<string>>();

function unavailableTopNoticeWeeksFor(documentValue: Document): Set<string> {
  let weekIds = unavailableTopNoticeWeeksByDocument.get(documentValue);
  if (!weekIds) {
    weekIds = new Set();
    unavailableTopNoticeWeeksByDocument.set(documentValue, weekIds);
  }
  return weekIds;
}

export function GalleryClient(props: GalleryClientProps) {
  return (
    <ApplauseCoreBoundary publishedVersionKeys={PUBLISHED_VERSION_KEYS}>
      <GalleryClientContent {...props} />
    </ApplauseCoreBoundary>
  );
}

function GalleryClientContent({ initialData, initialVersion, initialShareToastMessage }: GalleryClientProps) {
  const weeklyRanking = useApplauseWeeklyConsumer();
  const applauseStore = useApplauseStore();
  const { openSettings } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const fromHome = searchParams.get('fromHome');
  const { state: modalInteraction, patchModalInteractionState } = useModalInteraction();
  const { hasActiveRouteModal, isRouteModalOpening } = useRouteModalCoordinator();
  const {
    favoriteNames,
    toggleFavorite,
    defaultVersion,
    defaultPortraitVariant,
    isVersionHydrated,
    setDefaultVersion,
    setDefaultPortraitVariant,
  } = useUserPreferences();
  const initialShareToastRef = useRef<string | undefined>(undefined);
  const [gridColumnCount, setGridColumnCount] = useState<number>();
  const version = initialVersion;
  const data = initialData;
  const galleryPath = versionPath(version);
  const isGalleryModalPath = pathname.startsWith(`${galleryPath}/modal/`);
  const freezeGridMeasurements = modalInteraction.variant === 'gallery'
    && (isRouteModalOpening || hasActiveRouteModal || isGalleryModalPath);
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
    orderMode,
    setOrderMode,
    candidates,
    activeFilterCount,
    isFilteredView,
    hasPortraitVariants,
    galleryBackgroundSearch,
    resetFilters,
  } = useGalleryFilters({
    characters: data.characters,
    favoriteNames,
    pathname,
    version,
    modalVariant: modalInteraction.variant,
    modalBackgroundSearch: modalInteraction.backgroundSearch,
    onResetModalBackgroundSearch: () => {
      patchModalInteractionState((previous) => {
        if (previous.variant !== 'gallery') return {};
        if (previous.shareLanding) return {};
        if (previous.backgroundSearch === undefined) return {};
        return { backgroundSearch: undefined };
      });
    },
  });
  const ordering = useGalleryOrdering({
    candidates,
    version,
    query,
    mode: orderMode,
    weeklyRanking,
    featuredColumnCount: gridColumnCount,
    featureEnabled: !isFilteredView,
    freezeWeeklyRanking: freezeGridMeasurements,
  });
  const {
    characterSequenceEntries,
    getGalleryModalRouteScope,
    selectCharacter,
    buildCharacterRouteTarget,
    prefetchCharacterRoute,
  } = useGalleryModalOpening({
    version,
    filteredCharacters: ordering.characters,
    defaultPortraitVariant,
    galleryBackgroundSearch,
  });

  useSharePendingModalTarget({
    version,
    characters: data.characters,
    characterSequenceEntries,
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
    if (!initialShareToastMessage || initialShareToastRef.current === initialShareToastMessage) return;
    initialShareToastRef.current = initialShareToastMessage;
    showToast({ message: initialShareToastMessage, tone: 'error' });
  }, [initialShareToastMessage, showToast]);

  useEffect(() => {
    if (
      orderMode !== 'ranked'
      || isFilteredView
      || weeklyRanking.state !== 'ready'
      || !weeklyRanking.weekId
      || weeklyRanking.featuredTopByVersion?.[version]?.state !== 'unavailable'
    ) return;

    const weekId = weeklyRanking.weekId;
    const weekIds = unavailableTopNoticeWeeksFor(document);
    if (weekIds.has(weekId)) return;
    const timeout = window.setTimeout(() => {
      if (weekIds.has(weekId)) return;
      weekIds.add(weekId);
      showToast({ message: '上周 Top N 暂不可用，已按本周排序', tone: 'info' });
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [isFilteredView, orderMode, showToast, version, weeklyRanking]);

  const changeVersion = useCallback((nextVersion: VersionKey) => {
    if (nextVersion === version) return;
    setDefaultVersion(nextVersion);
    router.replace(versionPath(nextVersion));
  }, [router, setDefaultVersion, version]);

  const changeRankedSort = useCallback((enabled: boolean) => {
    if (enabled) void applauseStore.refreshWeeklyRanking();
    void setOrderMode(enabled ? 'ranked' : 'discovery');
  }, [applauseStore, setOrderMode]);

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
          <ActionDrawer
            className="c-page-header__action-menu"
            drawerClassName="c-page-header__action-drawer"
            expandDirection="left"
            triggerClassName="c-icon-button c-page-header__action-menu-trigger"
            triggerLabel="打开页面操作菜单"
            closeLabel="关闭页面操作菜单"
            triggerIcon={<Menu className="size-5" />}
            closeIcon={<X className="size-5" />}
          >
            {({ closeDrawer }) => (
              <>
                <IntentPrefetchLink
                  href={loreIndexPath(version) as import('next').Route}
                  className="c-page-header__utility-link"
                  title="设定集"
                  aria-label="设定集"
                  onClick={closeDrawer}
                >
                  <BookOpen className="h-4.5 w-4.5" />
                </IntentPrefetchLink>
                <IntentPrefetchLink
                  href={fortuneIndexPath(version) as import('next').Route}
                  className="c-page-header__utility-link"
                  title="气运库"
                  aria-label="气运库"
                  onClick={closeDrawer}
                >
                  <Sparkles className="h-4.5 w-4.5" />
                </IntentPrefetchLink>
                <IntentPrefetchLink
                  href="/changelog"
                  className="c-page-header__utility-link"
                  title="更新日志"
                  aria-label="更新日志"
                  onClick={closeDrawer}
                >
                  <History className="h-4.5 w-4.5" />
                </IntentPrefetchLink>
                <button
                  type="button"
                  className="c-page-header__utility-link"
                  title="设置"
                  aria-label="设置"
                  onClick={() => {
                    closeDrawer();
                    openSettings();
                  }}
                >
                  <Settings className="h-4.5 w-4.5" />
                </button>
              </>
            )}
          </ActionDrawer>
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
          rankedSortEnabled={orderMode === 'ranked'}
          rankingState={weeklyRanking.state}
          onRankedSortEnabledChange={changeRankedSort}
          defaultPortraitVariant={defaultPortraitVariant}
          onDefaultPortraitVariantChange={setDefaultPortraitVariant}
          hasPortraitVariants={hasPortraitVariants}
          version={version}
          onVersionChange={changeVersion}
          totalCount={data.characters.length}
          resultCount={candidates.length}
          activeFilterCount={activeFilterCount}
          onResetFilters={resetFilters}
        />

        <div className="l-results-panel">
          {candidates.length === 0 ? (
            <EmptyState />
          ) : (
            <VirtualizedCharacterGrid
              characters={ordering.characters}
              featuredRow={ordering.featuredRow}
              onColumnCountChange={setGridColumnCount}
              version={version}
              favoriteNames={favoriteNames}
              onToggleFavorite={toggleFavorite}
              onOpen={selectCharacter}
              onPrefetch={prefetchCharacterRoute}
              portraitVariant={defaultPortraitVariant}
              getRouteTarget={buildCharacterRouteTarget}
              freezeMeasurements={freezeGridMeasurements}
            />
          )}
        </div>
      </div>
    </main>
  );
}
