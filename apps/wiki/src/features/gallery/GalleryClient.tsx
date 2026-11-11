'use client';

import { publicPathname } from '@daoyuan/i18n/routing';
import { messages } from './gallery-client-messages';
import { NotificationBell } from '@daoyuan/notifications/ui/notification-center';
import type { LocalizedText } from '@daoyuan/i18n/core';
import { LocalizedMessage, useTranslations } from '@daoyuan/i18n/react';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Route } from 'next';
import { publicWikiRoute } from '@/shared/routing/public-route';
import { usePathname, useRouter } from 'next/navigation';
import { useQueryState } from 'nuqs';
import {
  ArrowUpRight,
  Users,
  BookOpen,
  History,
  Menu,
  Settings,
  Sparkles,
  Store,
  Trophy,
} from 'lucide-react';
import { useAppEntranceReadiness } from '@daoyuan/ui/app-entrance';
import { PageScrollProgress } from '@daoyuan/ui/page-scroll-progress';
import { REVEAL_STATE_CLASS, REVEAL_TIMINGS, useRevealPhase } from '@daoyuan/ui/reveal';
import { Topbar, TopbarMenu } from '@daoyuan/ui/topbar';
import { useSidebarState } from '@daoyuan/ui/sidebar-state';
import { CatalogSearchProgressStatus } from '@/shared/search/CatalogSearchControls';
import { useHydrated } from '@/shared/shell/useHydrated';
import { useToast } from '@daoyuan/ui/toast';
import { WikiMainNavigationLink } from '@/shared/shell/WikiMainNavigationLink';
import {
  MobileShellChrome,
  MobileShellFilterMenuActions,
  type MobileShellMenuRegistration,
  type MobileShellSearchRegistration,
} from '@daoyuan/ui/mobile-shell';
import { FavoritesOnlyButton, PortraitVariantButton, SpecialPortraitButton } from '@/features/gallery/components/GalleryQuickToggles';
import { FilterPanel, GalleryFilterSheet, SortModeControl } from '@/features/gallery/components/FilterPanel';
import { GalleryLoadingState } from '@/features/gallery/components/GalleryLoadingState';
import { GalleryResultsState } from '@/features/gallery/components/StateViews';
import { VersionControl } from '@/features/gallery/components/VersionControl';
import { VersionMenuGroup } from '@/shared/shell/VersionSelect';
import { VirtualizedCharacterGrid } from '@/features/gallery/components/VirtualizedCharacterGrid';
import { ThemeToggle } from '@daoyuan/ui/theme';
import type { VersionKey } from '@daoyuan/content/versioning/policy';
import { versionPath } from '@daoyuan/content/versioning/normalization';
import type { GalleryData, GalleryOrderMode, GalleryPackage, GallerySource } from '@/features/gallery/gallery';
import { galleryLorePath, gallerySourcePath, gallerySourceVersion } from '@/features/gallery/gallery-source';
import { useUserPreferences } from '@/features/preferences/UserPreferencesProvider';
import { useModalInteraction } from '@/features/modal/navigation/ModalInteractionProvider';
import { useRouteModalCoordinator } from '@/features/modal/navigation/RouteModalCoordinator';
import { isRootModalSlotPath } from '@/features/modal/navigation/canonical-modal-route';
import { GALLERY_SEARCH_MODES, useGalleryFilters } from "./use-gallery-filters";
import { SearchModeSwitch } from '@daoyuan/ui/search-mode';
import { useGalleryOrdering } from "./use-gallery-ordering";
import { useGalleryModalOpening } from '@/features/gallery/navigation/use-gallery-modal-opening';
import { useGalleryPendingModalTargetOpening } from '@/features/gallery/navigation/use-pending-modal-target-opening';
import type { GalleryPackageFilter } from '@/features/gallery/components/FilterPanel';
import {
  useApplauseStore,
  useApplauseWeeklyConsumer,
} from '@daoyuan/applause/client/provider';
import { ApplauseCoreBoundary } from '@daoyuan/applause/client/core-boundary';
import { useAuth } from '@daoyuan/auth/wiki/client';
import { fortuneIndexPath } from '@/features/fortune/routes';
import { consumeShareModalPendingTarget } from '@/features/modal/share-landing/share-modal-handoff';
import { getCatalogSearchProgress } from '@/shared/search/use-catalog-search';

export interface GalleryClientProps {
  initialData: GalleryData;
  /** The version's weekly rankings; a gallery without applause links none. */
  rankingsHref?: Route;
  initialShareToastMessage?: LocalizedText;
}

/** The page's own titles, by source. */
const SOURCE_TITLES = {
  builtin: { mobileTitle: 'characterCatalog', heading: 'daoyuanCharacterCatalog' },
  workshop: { mobileTitle: 'workshopCharacters', heading: 'workshopCharacters' },
} as const satisfies Record<GallerySource['kind'], Readonly<Record<string, keyof typeof messages.en>>>;

const NO_PACKAGES: readonly GalleryPackage[] = [];

/**
 * Owns the reveal phase, so clearing the reveal class when its window ends re-renders only this root; the page
 * inside it is the same element and is neither rendered nor measured again.
 */
function GalleryPageRoot({
  pending,
  filterPanelCollapsed,
  children,
}: Readonly<{ pending: boolean; filterPanelCollapsed: boolean; children: ReactNode }>) {
  const revealPhase = useRevealPhase(pending);

  if (pending) {
    return <GalleryLoadingState />;
  }

  return (
    <main
      className={`l-app-shell c-gallery-page${filterPanelCollapsed ? ' is-filter-panel-collapsed' : ''}${revealPhase === 'revealing' ? ` ${REVEAL_STATE_CLASS}` : ''}`}
      style={REVEAL_TIMINGS}
    >
      {children}
    </main>
  );
}

export function GalleryClient(props: GalleryClientProps) {
  // Applause belongs to a version's characters; the Workshop gallery keeps the store inert.
  return (
    <ApplauseCoreBoundary enabled={gallerySourceVersion(props.initialData.source) !== null}>
      <GalleryClientContent {...props} />
    </ApplauseCoreBoundary>
  );
}

function GalleryClientContent({
  initialData,
  rankingsHref,
  initialShareToastMessage,
}: GalleryClientProps) {
  const t = useTranslations(messages);
  const searchModes = useMemo(() => [
    { ...GALLERY_SEARCH_MODES[0], label: t(GALLERY_SEARCH_MODES[0].label), description: t(GALLERY_SEARCH_MODES[0].description) },
    { ...GALLERY_SEARCH_MODES[1], label: t(GALLERY_SEARCH_MODES[1].label), description: t(GALLERY_SEARCH_MODES[1].description) },
  ] as const, [t]);
  const hydrated = useHydrated();
  const weeklyRanking = useApplauseWeeklyConsumer();
  const applauseStore = useApplauseStore();
  const { openSettings } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();
  const pathname = publicPathname(usePathname() ?? '');
  const [fromHome, setFromHome] = useQueryState('fromHome');
  const { state: modalInteraction, patchModalInteractionState } = useModalInteraction();
  const { hasActiveRouteModal, isRouteModalOpening } = useRouteModalCoordinator();
  const {
    favoriteIds,
    toggleFavorite,
    defaultVersion,
    portraitPreferences,
    isVersionHydrated,
    setDefaultVersion,
    setPortraitPreference,
  } = useUserPreferences();
  const initialShareToastRef = useRef<string | undefined>(undefined);
  const [gridColumnCount, setGridColumnCount] = useState<number>();
  const data = initialData;
  const { source } = data;
  const version = gallerySourceVersion(source);
  const titles = SOURCE_TITLES[source.kind];
  const galleryPath = gallerySourcePath(source);
  const isGalleryModalPath = isRootModalSlotPath(pathname);
  const freezeGridMeasurements = modalInteraction.variant === 'gallery'
    && (isRouteModalOpening || hasActiveRouteModal || isGalleryModalPath);
  const resetModalBackgroundFilters = useCallback((remainingSearch?: string) => {
    patchModalInteractionState((previous) => {
      if (previous.variant !== 'gallery') return {};
      if (previous.shareLanding) return {};
      if (previous.backgroundSearch === remainingSearch) return {};
      return { backgroundSearch: remainingSearch };
    });
  }, [patchModalInteractionState]);
  const {
    searchable,
    query,
    setQuery,
    searchMode,
    setSearchMode,
    genders,
    setGenders,
    worlds,
    setWorlds,
    realms,
    setRealms,
    affiliations,
    setAffiliations,
    packageIds,
    selectedPackageIds,
    setPackageIds,
    favoritesOnly,
    setFavoritesOnly,
    orderMode,
    setOrderMode,
    candidates,
    searchActive,
    searchIndexState,
    preloadSearchIndex,
    retrySearchIndex,
    activeFilterCount,
    isFilteredView,
    hasFemalePortraits,
    hasSpecialPortraits,
    galleryBackgroundSearch,
    resetFilters,
  } = useGalleryFilters({
    characters: data.characters,
    packages: 'packages' in data ? data.packages : NO_PACKAGES,
    favoriteIds,
    pathname,
    source,
    modalVariant: modalInteraction.variant,
    modalBackgroundSearch: modalInteraction.backgroundSearch,
    onResetModalBackgroundFilters: resetModalBackgroundFilters,
  });
  const ordering = useGalleryOrdering({
    candidates,
    searchActive,
    mode: orderMode,
    weeklyRanking,
    featuredTop: 'featuredTop' in data ? data.featuredTop : undefined,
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
    source,
    filteredCharacters: ordering.characters,
    portraitPreferences,
    galleryBackgroundSearch,
  });

  useGalleryPendingModalTargetOpening({
    source,
    characters: data.characters,
    characterSequenceEntries,
    getGalleryModalRouteScope,
    consumePendingTarget: consumeShareModalPendingTarget,
  });

  // The default-version redirect is a version gallery's; the Workshop gallery has none.
  const redirectsFromHome = version !== null && fromHome === 'true';
  useEffect(() => {
    if (redirectsFromHome) {
      const params = new URLSearchParams(window.location.search);
      params.delete('fromHome');
      const search = params.toString();

      if (defaultVersion !== version) {
        const path = versionPath(defaultVersion);
        router.replace(search ? `${path}?${search}` : path);
      } else {
        void setFromHome(null);
      }
    }
  }, [redirectsFromHome, defaultVersion, version, router, setFromHome]);

  useEffect(() => {
    if (!initialShareToastMessage || initialShareToastRef.current === initialShareToastMessage.en) return;
    initialShareToastRef.current = initialShareToastMessage.en;
    showToast({ message: <LocalizedMessage message={initialShareToastMessage} />, tone: 'error' });
  }, [initialShareToastMessage, showToast]);

  // From the Workshop gallery, a version opens that version's gallery.
  const changeVersion = useCallback((nextVersion: VersionKey) => {
    if (nextVersion === version) return;
    setDefaultVersion(nextVersion);
    router.replace(versionPath(nextVersion));
  }, [router, setDefaultVersion, version]);

  const changeOrderMode = useCallback((nextMode: GalleryOrderMode) => {
    if (nextMode === 'ranked') void applauseStore.refreshWeeklyRanking();
    setOrderMode(nextMode);
  }, [applauseStore, setOrderMode]);

  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const filterReturnFocusRef = useRef<(() => void) | null>(null);
  const [isFilterPanelCollapsed, setIsFilterPanelCollapsed] = useSidebarState(false);
  const changeSidebar = setIsFilterPanelCollapsed;
  const canResetFilters = activeFilterCount > 0;
  const searchProgress = getCatalogSearchProgress(searchIndexState);
  const searchStatusLabel = searchProgress === 'initial-loading'
    ? t('loadingCharacterSearch')
    : searchProgress === 'updating'
      ? t('updatingCharacterResults')
      : searchIndexState.status === 'error'
        ? t('searchUnavailable')
        : undefined;
  const hasResultsState = searchIndexState.status === 'error'
    || candidates.length === 0;
  // Hydration and fromHome deep links wait for preferences before showing the page.
  // The first ready frame plays the staggered reveal once per window.
  const galleryPending = !hydrated
    || (redirectsFromHome && (!isVersionHydrated || defaultVersion !== version));
  // The same readiness releases a pending site preloader; search, rankings and portraits stay lazy.
  useAppEntranceReadiness({ ready: !galleryPending });

  const packageFilter = useMemo<GalleryPackageFilter | undefined>(() => (
    packageIds.length === 0 || !('packages' in data)
      ? undefined
      : { packages: data.packages, selected: selectedPackageIds, onChange: setPackageIds }
  ), [data, packageIds.length, selectedPackageIds, setPackageIds]);

  const mobileSearch = useMemo<MobileShellSearchRegistration | undefined>(() => (searchable ? {
    prefix: <SearchModeSwitch value={searchMode} onValueChange={setSearchMode} options={searchModes} />,
    label: t('searchCharacters'),
    value: query,
    onValueChange: setQuery,
    onIntent: preloadSearchIndex,
    placeholder: searchMode === 'keywords' ? t('searchCharactersPlaceholder') : t('searchCharactersFullTextPlaceholder'),
    resetLabel: t('resetConditions'),
    onReset: resetFilters,
  } : undefined), [preloadSearchIndex, query, resetFilters, searchMode, searchModes, searchable, setQuery, setSearchMode, t]);
  const mobileMenu = useMemo<MobileShellMenuRegistration>(() => ({
    label: t('characterFiltersSettings'),
    badgeCount: activeFilterCount,
    items: [
      {
        kind: 'custom',
        key: 'quick-toggles',
        content: (
          <div className="c-gallery-mobile-menu__quick-toggles" role="group" aria-label={t('characterQuickOptions')}>
            <PortraitVariantButton
              id="mobile-menu-portrait-default"
              active={portraitPreferences.female}
              onActiveChange={(enabled) => setPortraitPreference('female', enabled)}
              disabled={!hasFemalePortraits}
            />
            <SpecialPortraitButton
              id="mobile-menu-portrait-special"
              active={portraitPreferences.special}
              onActiveChange={(enabled) => setPortraitPreference('special', enabled)}
              disabled={!hasSpecialPortraits}
            />
            <FavoritesOnlyButton
              id="mobile-menu-favorites-only"
              favoritesOnly={favoritesOnly}
              onFavoritesOnlyChange={setFavoritesOnly}
              label={t('favoritesOnly')}
            />
          </div>
        ),
      },
      ...(version === null ? [] : [{
        kind: 'custom' as const,
        key: 'sort',
        content: (
          <SortModeControl
            mode={orderMode}
            rankingState={weeklyRanking.state}
            onModeChange={changeOrderMode}
          />
        ),
      }]),
      ...(rankingsHref === undefined ? [] : [
        { kind: 'separator' as const, key: 'sort-rankings-separator' },
        {
          kind: 'action' as const,
          key: 'rankings',
          label: t('rankings'),
          icon: Trophy,
          onSelect: () => router.push(rankingsHref),
        },
      ]),
      { kind: 'separator', key: 'rankings-filters-separator' },
      {
        kind: 'custom',
        key: 'filter-actions',
        content: (
          <MobileShellFilterMenuActions
            activeFilterCount={activeFilterCount}
            ariaLabel={t('characterFilterActions')}
            resetLabel={t('resetConditions')}
            resetDisabled={!canResetFilters}
            onOpenFilters={(returnFocus) => {
              filterReturnFocusRef.current = returnFocus;
              setFilterSheetOpen(true);
            }}
            onResetFilters={resetFilters}
          />
        ),
      },
      {
        kind: 'custom',
        key: 'version',
        content: <VersionMenuGroup label={t('version')} version={version} onVersionChange={changeVersion} />,
      },
    ],
  }), [
    activeFilterCount,
    canResetFilters,
    changeOrderMode,
    changeVersion,
    favoritesOnly,
    hasFemalePortraits,
    hasSpecialPortraits,
    orderMode,
    portraitPreferences.female,
    portraitPreferences.special,
    rankingsHref,
    resetFilters,
    router,
    setFavoritesOnly,
    setPortraitPreference,
    t,
    version,
    weeklyRanking.state,
  ]);

  return (
    <GalleryPageRoot pending={galleryPending} filterPanelCollapsed={isFilterPanelCollapsed}>
      <PageScrollProgress label={t('characterBrowsingProgress')} />
      <CatalogSearchProgressStatus label={searchProgress ? searchStatusLabel : undefined} />
      <MobileShellChrome
        title={t(titles.mobileTitle)}
        search={mobileSearch}
        menu={mobileMenu}
      />
      <GalleryFilterSheet
        open={filterSheetOpen}
        onOpenChange={setFilterSheetOpen}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          filterReturnFocusRef.current?.();
          filterReturnFocusRef.current = null;
        }}
        resultCount={candidates.length}
        totalCount={data.characters.length}
        resultStatusLabel={searchStatusLabel}
        canReset={canResetFilters}
        onReset={resetFilters}
        genders={genders}
        onGendersChange={setGenders}
        worlds={worlds}
        onWorldsChange={setWorlds}
        realms={realms}
        onRealmsChange={setRealms}
        affiliations={affiliations}
        onAffiliationsChange={setAffiliations}
        packageFilter={packageFilter}
      />
      <header className="c-gallery-topbar c-app-entrance__topbar">
        <Topbar className="c-app-entrance__cascade">
          <button type="button" className="c-topbar__icon" aria-label={isFilterPanelCollapsed ? t('expandCharacterFilters') : t('collapseCharacterFilters')}
            aria-controls="gallery-filter-panel" aria-expanded={!isFilterPanelCollapsed}
            onClick={() => changeSidebar((collapsed) => !collapsed)}>
            <Menu aria-hidden="true" />
          </button>
          <a className="c-topbar__brand" href="/">{t('daoyuan')}<em>WIKI</em></a>
          <TopbarMenu label={t('characterList')}>
            <nav aria-label={t('wikiMainNavigation')}>
              <WikiMainNavigationLink href={galleryPath} aria-current="page"><Users aria-hidden="true" />{t('characterList')}</WikiMainNavigationLink>
              <WikiMainNavigationLink href={galleryLorePath(source)}><BookOpen aria-hidden="true" />{t('lore')}</WikiMainNavigationLink>
              {version === null ? null : (
                <WikiMainNavigationLink href={fortuneIndexPath(version)}><Sparkles aria-hidden="true" />{t('fortuneLibrary')}</WikiMainNavigationLink>
              )}
              <WikiMainNavigationLink href={publicWikiRoute('/changelog')}><History aria-hidden="true" />{t('changelog')}</WikiMainNavigationLink>
            </nav>
          </TopbarMenu>
          <div className="c-gallery-topbar__version"><VersionControl version={version} onVersionChange={changeVersion} /></div>
          {searchable ? (
            <div className="c-topbar__search" role="search">
              <SearchModeSwitch value={searchMode} onValueChange={setSearchMode} options={searchModes} />
              <input id="character-search" type="search" aria-label={t('searchCharacters')} value={query}
                onFocus={preloadSearchIndex} onChange={(event) => setQuery(event.target.value)}
                placeholder={searchMode === 'keywords' ? t('searchCharactersPlaceholder') : t('searchCharactersFullTextPlaceholder')} />
            </div>
          ) : null}
          <div className="c-topbar__actions">
            <NotificationBell className="c-topbar__icon" />
            {rankingsHref === undefined ? null : (
              <WikiMainNavigationLink href={rankingsHref} className="c-topbar__icon" aria-label={t('rankings')}><Trophy aria-hidden="true" /></WikiMainNavigationLink>
            )}
            <ThemeToggle />
            <button type="button" className="c-topbar__icon" aria-label={t('settings')} onClick={openSettings}><Settings aria-hidden="true" /></button>
            <a href="/workshop" className="c-topbar__exit" aria-label={t('daoyuanWorkshop')}><Store aria-hidden="true" /><span>{t('workshop')}</span><ArrowUpRight aria-hidden="true" /></a>
          </div>
        </Topbar>
      </header>
      <h1 className="c-gallery-title sr-only">{t(titles.heading)}</h1>

      <div className="l-content-layout">
        <FilterPanel
          packageFilter={packageFilter}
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
          sortable={version !== null}
          orderMode={orderMode}
          rankingState={weeklyRanking.state}
          onOrderModeChange={changeOrderMode}
          portraitPreferences={portraitPreferences}
          onPortraitPreferenceChange={setPortraitPreference}
          hasFemalePortraits={hasFemalePortraits}
          hasSpecialPortraits={hasSpecialPortraits}
          totalCount={data.characters.length}
          resultCount={candidates.length}
          resultStatusLabel={searchStatusLabel}
          activeFilterCount={activeFilterCount}
          isCollapsed={isFilterPanelCollapsed}
          onCollapsedChange={changeSidebar}
        />

        <div
          className={`l-results-panel c-app-entrance__main${hasResultsState ? ' l-results-panel--empty' : ''}`}
        >
          {searchIndexState.status === 'error' ? (
            <GalleryResultsState
              state="error"
              recoverable={searchIndexState.recoverable}
              onRetry={retrySearchIndex}
              onReload={() => window.location.reload()}
            />
          ) : candidates.length === 0 ? (
            <GalleryResultsState
              state="empty"
              onResetFilters={activeFilterCount > 0 ? resetFilters : undefined}
            />
          ) : (
            <VirtualizedCharacterGrid
              characters={ordering.characters}
              featuredRow={ordering.featuredRow}
              onColumnCountChange={setGridColumnCount}
              source={source}
              favoriteIds={favoriteIds}
              onToggleFavorite={toggleFavorite}
              onOpen={selectCharacter}
              onRouteIntent={prefetchCharacterRoute}
              portraitPreferences={portraitPreferences}
              getRouteTarget={buildCharacterRouteTarget}
              freezeMeasurements={freezeGridMeasurements}
            />
          )}
        </div>
      </div>
    </GalleryPageRoot>
  );
}
