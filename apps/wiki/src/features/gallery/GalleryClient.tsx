'use client';

import { publicPathname } from '@daoyuan/i18n/routing';
import { messages } from './gallery-client-messages';
import { messages as componentMessages } from './components/messages';
import { NotificationBell } from '@daoyuan/notifications/ui/notification-center';
import type { LocalizedText } from '@daoyuan/i18n/core';
import { LocalizedMessage, useTranslations } from '@daoyuan/i18n/react';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Route } from 'next';
import { usePathname, useRouter } from 'next/navigation';
import { useQueryState } from 'nuqs';
import {
  ArrowUpRight,
  Menu,
  Settings,
  Store,
  Trophy,
} from 'lucide-react';
import { DocumentLink } from '@daoyuan/ui/document-link';
import { useAppEntranceReadiness } from '@daoyuan/ui/app-entrance';
import { GalleryFontPreload } from '@daoyuan/ui/font-preload';
import { PageScrollProgress } from '@daoyuan/ui/page-scroll-progress';
import { REVEAL_STATE_CLASS, useRevealPhase } from '@daoyuan/ui/reveal';
import { GALLERY_REVEAL_WINDOW_MS } from '@/features/gallery/components/gallery-reveal';
import { Topbar, TopbarMenu } from '@daoyuan/ui/topbar';
import { useSidebarState } from '@daoyuan/ui/sidebar-state';
import { CatalogSearchProgressStatus } from '@/shared/search/CatalogSearchControls';
import { useHydrated } from '@daoyuan/ui/use-hydrated';
import { useToast } from '@daoyuan/ui/toast';
import { RankingsToggle } from '@/shared/shell/RankingsToggle';
import { wikiMainNavigation } from '@/shared/shell/main-navigation';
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
import { GalleryMap, WorldMapEntry } from '@/features/gallery/components/WorldMapFilter';
import { VersionMenuGroup } from '@/shared/shell/VersionSelect';
import { VirtualizedCharacterGrid } from '@/features/gallery/components/VirtualizedCharacterGrid';
import { ThemeToggle } from '@daoyuan/ui/theme';
import { useWikiVisibility } from '@daoyuan/content/wiki-dataset/visibility';
import { LOCATIONS } from '@daoyuan/world-map/atlas';
import type { MapSize } from '@daoyuan/world-map/ui';
import type { VersionKey } from '@daoyuan/content/versioning';
import { versionPath } from '@daoyuan/content/versioning';
import { ZONE_PATHS } from '@daoyuan/content/zones';
import type { GalleryData, GalleryOrderMode, GalleryPackage, GallerySource } from '@/features/gallery/gallery';
import { galleryCharacterPath, gallerySourcePath, gallerySourceVersion } from '@/features/gallery/gallery-source';
import { useUserPreferences } from '@/features/preferences/UserPreferencesProvider';
import { useModalInteractionActions, useModalInteractionSelector, type ModalInteractionState } from '@/features/modal/navigation/ModalInteractionProvider';
import { useRouteModalStatus, type RouteModalStatus } from '@/features/modal/navigation/RouteModalCoordinator';
import { isRootModalSlotPath } from '@/features/modal/navigation/canonical-modal-route';
import { livesInOne } from './filter-characters';
import { WORLD_MAP_VISIBILITY_PATH } from './world-map-visibility-path';
import { useGallerySearchModes } from "./gallery-search-modes";
import { useGalleryFilters } from "./use-gallery-filters";
import { SearchModeSwitch } from '@daoyuan/ui/search-mode';
import { useGalleryOrdering } from "./use-gallery-ordering";
import { useGalleryModalOpening } from '@/features/gallery/navigation/use-gallery-modal-opening';
import { useGalleryPendingModalTargetOpening } from '@/features/gallery/navigation/use-pending-modal-target-opening';
import {
  useApplauseStore,
  useApplauseWeeklyConsumer,
} from '@daoyuan/applause/client/provider';
import { ApplauseCoreBoundary } from '@daoyuan/applause/client/core-boundary';
import { useAuth } from '@daoyuan/auth/wiki/client';
import { consumeShareModalPendingTarget } from '@/features/modal/share-landing/share-modal-handoff';
import { getCatalogSearchProgress } from '@/shared/search/use-catalog-search';

export interface GalleryClientProps {
  /** What follows the gallery on the page. */
  children?: ReactNode;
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

const MENU_SECTION_LABELS = {
  character: 'characterList',
  lore: 'lore',
  fortune: 'fortuneLibrary',
  changelog: 'changelog',
} as const;
const NO_PACKAGES: readonly GalleryPackage[] = [];
/** Characters the map's inscription names. */
const NAMED_RESIDENTS = 6;

// Narrow subscriptions: a modal's sequence patch or presence change that keeps
// these values re-renders nothing here.
const selectModalVariant = (state: ModalInteractionState) => state.variant;
const selectModalBackgroundSearch = (state: ModalInteractionState) => state.backgroundSearch;
const selectHasRouteModal = (status: RouteModalStatus) => status.isRouteModalOpening || status.hasActiveRouteModal;

/**
 * Owns the reveal phase, so clearing the reveal class when its window ends re-renders only this root; the page
 * inside it is the same element and is neither rendered nor measured again.
 */
function GalleryPageRoot({
  pending,
  filterPanelCollapsed,
  covered,
  map,
  children,
}: Readonly<{ pending: boolean; filterPanelCollapsed: boolean; /** Whether the map takes the whole screen. */ covered: boolean; map: ReactNode; children: ReactNode }>) {
  const revealPhase = useRevealPhase(pending, GALLERY_REVEAL_WINDOW_MS);

  if (pending) {
    return <GalleryLoadingState />;
  }

  return (
    <>
      <main
        inert={covered}
        className={`l-app-shell c-gallery-page${filterPanelCollapsed ? ' is-filter-panel-collapsed' : ''}${revealPhase === 'revealing' ? ` ${REVEAL_STATE_CLASS}` : ''}`}
      >
        {children}
      </main>
      {map}
    </>
  );
}

export function GalleryClient(props: GalleryClientProps) {
  // Applause belongs to a version's characters; the Workshop gallery keeps the store inert.
  return (
    <ApplauseCoreBoundary enabled={gallerySourceVersion(props.initialData.source) !== null}>
      <GalleryFontPreload />
      <GalleryClientContent {...props} />
    </ApplauseCoreBoundary>
  );
}

function GalleryClientContent({
  initialData,
  rankingsHref,
  initialShareToastMessage,
  children,
}: GalleryClientProps) {
  const t = useTranslations(messages);
  const componentText = useTranslations(componentMessages);
  const searchModes = useGallerySearchModes();
  const hydrated = useHydrated();
  const weeklyRanking = useApplauseWeeklyConsumer();
  const applauseStore = useApplauseStore();
  const { openSettings } = useAuth();
  const { showToast } = useToast();
  const router = useRouter();
  const pathname = publicPathname(usePathname() ?? '');
  const [fromHome, setFromHome] = useQueryState('fromHome');
  const { patchModalInteractionState } = useModalInteractionActions();
  const modalVariant = useModalInteractionSelector(selectModalVariant);
  const modalBackgroundSearch = useModalInteractionSelector(selectModalBackgroundSearch);
  const hasRouteModal = useRouteModalStatus(selectHasRouteModal);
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
  // The atlas describes the game's own characters; a Workshop character carries nothing that places it.
  const hasMap = useWikiVisibility(version === null ? null : WORLD_MAP_VISIBILITY_PATH);
  const titles = SOURCE_TITLES[source.kind];
  const galleryPath = gallerySourcePath(source);
  const isGalleryModalPath = isRootModalSlotPath(pathname);
  const freezeGridMeasurements = modalVariant === 'gallery'
    && (hasRouteModal || isGalleryModalPath);
  // The opening modal owns the background search before its detail URL commits.
  const preserveBackgroundSearch = modalVariant === 'gallery'
    && (hasRouteModal || pathname !== galleryPath);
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
    filterGroups,
    locationIds,
    setLocation,
    mappedCharacters,
    favoritesOnly,
    setFavoritesOnly,
    orderMode,
    setOrderMode,
    candidates,
    searchActive,
    searchIndexState,
    preloadSearchIndex,
    retrySearchIndex,
    activeFilters,
    hasFemalePortraits,
    hasSpecialPortraits,
    galleryBackgroundSearch,
    resetFilters,
  } = useGalleryFilters({
    characters: data.characters,
    packages: 'packages' in data ? data.packages : NO_PACKAGES,
    favoriteIds,
    source,
    hasMap,
    preservedBackgroundSearch: preserveBackgroundSearch ? modalBackgroundSearch : undefined,
    onResetModalBackgroundFilters: resetModalBackgroundFilters,
  });
  const activeFilterCount = activeFilters.length;
  const canResetFilters = activeFilterCount > 0;
  const ordering = useGalleryOrdering({
    candidates,
    searchActive,
    mode: orderMode,
    weeklyRanking,
    featuredTop: 'featuredTop' in data ? data.featuredTop : undefined,
    featuredColumnCount: gridColumnCount,
    featureEnabled: !canResetFilters,
    freezeWeeklyRanking: freezeGridMeasurements,
  });
  const {
    galleryModalOrigin,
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
    galleryModalOrigin,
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
  const [mapSize, setMapSize] = useState<MapSize>('folded');
  const mapCoversPage = hasMap && mapSize === 'full';
  const placeNames = [...locationIds].map((id) => LOCATIONS.get(id)?.name ?? componentText('unrecordedPlace'));
  const filterReturnFocusRef = useRef<(() => void) | null>(null);
  /** Where focus goes after a map that the phone's filter sheet opened: that sheet is gone by then, and a phone draws no folded map. */
  const mapReturnFocusRef = useRef<(() => void) | null>(null);
  const changeMapSize = (size: MapSize) => {
    setMapSize(size);
    if (size !== 'folded') return;
    mapReturnFocusRef.current?.();
    mapReturnFocusRef.current = null;
  };
  const mapEntry = hasMap ? (
    <WorldMapEntry selected={locationIds} onOpen={() => {
      mapReturnFocusRef.current = filterReturnFocusRef.current;
      filterReturnFocusRef.current = null;
      setFilterSheetOpen(false);
      setMapSize('full');
    }} />
  ) : undefined;
  const residentsOf = (locationId: string) => {
    const location = new Set([locationId]);
    return ordering.characters.filter((character) => livesInOne(character, location)).slice(0, NAMED_RESIDENTS).map((character) => {
      const target = buildCharacterRouteTarget(character);
      return {
        name: character.name,
        href: target.displayPath ?? galleryCharacterPath(source, character),
        onOpen: () => selectCharacter(character),
        onIntent: () => prefetchCharacterRoute(target),
      };
    });
  };
  const [isFilterPanelCollapsed, setIsFilterPanelCollapsed] = useSidebarState(false);
  const changeSidebar = setIsFilterPanelCollapsed;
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
  // A fromHome link waits for the preferred version, so the version it names never flashes.
  // The first ready frame plays the staggered reveal once per window.
  const galleryPending = redirectsFromHome && (!isVersionHydrated || defaultVersion !== version);
  // The site preloader also waits for hydration, which settles the visit's order and reads fromHome;
  // search, rankings and portraits stay lazy.
  useAppEntranceReadiness({ ready: hydrated && !galleryPending });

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

  // The trophy beside the menu opens rankings; the Workshop's gallery offers no fortunes.
  const menuSections = wikiMainNavigation(version, version ?? defaultVersion).flatMap((item) => (
    item.section === 'rankings' || (item.section === 'fortune' && version === null)
      ? []
      : [{ ...item, labelKey: MENU_SECTION_LABELS[item.section] }]
  ));

  return (
    <GalleryPageRoot pending={galleryPending} filterPanelCollapsed={isFilterPanelCollapsed} covered={mapCoversPage} map={hasMap ? (
      <GalleryMap size={mapSize} onSizeChange={changeMapSize} characters={mappedCharacters} placeNames={placeNames}
        selected={locationIds} onSelect={setLocation} resultCount={candidates.length} residentsOf={residentsOf} />
    ) : null}>
      <PageScrollProgress label={t('characterBrowsingProgress')} />
      <CatalogSearchProgressStatus label={searchProgress ? searchStatusLabel : undefined} />
      <MobileShellChrome
        title={t(titles.mobileTitle)}
        search={mobileSearch}
        menu={mobileMenu}
        inert={mapCoversPage}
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
        groups={filterGroups}
        mapEntry={mapEntry}
      />
      <header className="c-gallery-topbar c-app-entrance__topbar">
        <Topbar className="c-app-entrance__cascade">
          <button type="button" className="c-topbar__icon" aria-label={isFilterPanelCollapsed ? t('expandCharacterFilters') : t('collapseCharacterFilters')}
            aria-controls="gallery-filter-panel" aria-expanded={!isFilterPanelCollapsed}
            onClick={() => changeSidebar((collapsed) => !collapsed)}>
            <Menu aria-hidden="true" />
          </button>
          <DocumentLink className="c-topbar__brand" href="/">{t('daoyuan')}<em>WIKI</em></DocumentLink>
          <TopbarMenu label={t('characterList')}>
            <nav aria-label={t('wikiMainNavigation')}>
              {menuSections.map(({ section, icon: Icon, href, labelKey }) => (
                <WikiMainNavigationLink key={section} href={href} aria-current={section === 'character' ? 'page' : undefined}>
                  <Icon aria-hidden="true" />{t(labelKey)}
                </WikiMainNavigationLink>
              ))}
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
              <RankingsToggle href={rankingsHref} current={false} />
            )}
            <ThemeToggle />
            <button type="button" className="c-topbar__icon" aria-label={t('settings')} onClick={openSettings}><Settings aria-hidden="true" /></button>
            <DocumentLink href={ZONE_PATHS.workshop.basePath} className="c-topbar__exit" aria-label={t('daoyuanWorkshop')}><Store aria-hidden="true" /><span>{t('workshop')}</span><ArrowUpRight aria-hidden="true" /></DocumentLink>
          </div>
        </Topbar>
      </header>
      <h1 className="c-gallery-title sr-only">{t(titles.heading)}</h1>

      <div className="l-content-layout">
        <FilterPanel
          groups={filterGroups}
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
          activeFilters={activeFilters}
          placeNames={placeNames}
          onReset={resetFilters}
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
              onResetFilters={canResetFilters ? resetFilters : undefined}
            />
          ) : (
            <VirtualizedCharacterGrid
              characters={ordering.characters}
              featuredCount={ordering.featuredCount}
              deferImages={ordering.provisional}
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
      {children}
    </GalleryPageRoot>
  );
}
