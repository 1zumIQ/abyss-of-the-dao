'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Route } from 'next';
import { usePathname, useRouter } from 'next/navigation';
import { useQueryState } from 'nuqs';
import { NuqsAdapter as BrowserQueryAdapter } from 'nuqs/adapters/react';
import {
  ArrowUpRight,
  Users,
  BookOpen,
  History,
  ImageIcon,
  Menu,
  Settings,
  Sparkles,
  Store,
  Trophy,
} from 'lucide-react';
import { PageScrollProgress } from '@daoyuan/ui/page-scroll-progress';
import { REVEAL_STATE_CLASS, REVEAL_TIMINGS, useRevealPhase } from '@daoyuan/ui/reveal';
import { Topbar, TopbarMenu } from '@daoyuan/ui/topbar';
import { useSidebarState } from '@daoyuan/ui/sidebar-state';
import { CatalogSearchProgressStatus } from '@/shared/ui/CatalogSearchControls';
import { useHydrated } from '@/shared/ui/useHydrated';
import { useToast } from '@/shared/ui/ToastProvider';
import { WikiMainNavigationLink } from '@/shared/ui/WikiMainNavigationLink';
import {
  MobileShellChrome,
  MobileShellFilterMenuActions,
} from '@daoyuan/ui/mobile-shell';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@daoyuan/ui/sheet';
import {
  FavoritesOnlyButton,
  FilterPanel,
  GalleryFilterControls,
  GalleryFilterSheetFooter,
  GalleryLoadingState,
  GalleryResultsState,
  PortraitVariantButton,
  SpecialPortraitButton,
  SortModeControl,
  VersionControl,
  VirtualizedCharacterGrid,
} from '@/modules/catalog/gallery/ui';
import { ThemeToggle } from '@daoyuan/ui/theme';
import {
  VERSION_LABELS,
} from '@daoyuan/catalog/versioning/registry';
import {
  VERSION_SELECTOR_ORDER,
  type VersionKey,
} from '@daoyuan/catalog/versioning/policy';
import { versionPath } from '@daoyuan/catalog/versioning/normalization';
import type {
  GalleryData,
  GalleryOrderMode,
} from '@/modules/catalog/gallery/contracts';
import { useUserPreferences } from '@/modules/catalog/preferences/client/UserPreferencesProvider';
import { useModalInteraction } from '@/modules/catalog/modal/client/ModalInteractionProvider';
import { useRouteModalCoordinator } from '@/modules/catalog/modal/client/RouteModalCoordinator';
import { isRootModalSlotPath } from '@/modules/catalog/modal/routes';
import { GALLERY_SEARCH_MODES, useGalleryFilters } from './use-gallery-filters';
import { SearchModeSwitch } from '@daoyuan/ui/search-mode';
import { useGalleryOrdering } from './use-gallery-ordering';
import {
  useGalleryModalOpening,
  useGalleryPendingModalTargetOpening,
} from '@/modules/catalog/gallery/modal-opening';
import {
  useApplauseStore,
  useApplauseWeeklyConsumer,
} from '@/modules/catalog/applause/client/ApplauseProvider';
import { ApplauseCoreBoundary } from '@/modules/catalog/applause/client/ApplauseCoreBoundary';
import { useGalleryClient } from './gallery-client-context';
import { getCatalogSearchProgress } from '@/modules/catalog/search/client/use-catalog-search';

export interface GalleryClientProps {
  initialData: GalleryData;
  initialVersion: VersionKey;
  rankingsHref: Route;
  initialShareToastMessage?: string;
}

export function GalleryClient(props: GalleryClientProps) {
  return (
    <BrowserQueryAdapter>
      <ApplauseCoreBoundary>
        <GalleryClientContent {...props} />
      </ApplauseCoreBoundary>
    </BrowserQueryAdapter>
  );
}

function GalleryClientContent({
  initialData,
  initialVersion,
  rankingsHref,
  initialShareToastMessage,
}: GalleryClientProps) {
  const hydrated = useHydrated();
  const weeklyRanking = useApplauseWeeklyConsumer();
  const applauseStore = useApplauseStore();
  const {
    openSettings,
    consumePendingModalTarget,
    resolveFortuneIndexPath,
    resolveLoreIndexPath,
  } = useGalleryClient();
  const { showToast } = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const [fromHome, setFromHome] = useQueryState('fromHome');
  const { state: modalInteraction, patchModalInteractionState } = useModalInteraction();
  const { hasActiveRouteModal, isRouteModalOpening } = useRouteModalCoordinator();
  const {
    favoriteNames,
    toggleFavorite,
    defaultVersion,
    portraitPreferences,
    isVersionHydrated,
    setDefaultVersion,
    setPortraitPreference,
  } = useUserPreferences();
  const initialShareToastRef = useRef<string | undefined>(undefined);
  const [gridColumnCount, setGridColumnCount] = useState<number>();
  const version = initialVersion;
  const data = initialData;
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
    favoritesOnly,
    setFavoritesOnly,
    orderMode,
    setOrderMode,
    candidates,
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
    favoriteNames,
    pathname,
    version,
    generatedAt: data.generatedAt,
    modalVariant: modalInteraction.variant,
    modalBackgroundSearch: modalInteraction.backgroundSearch,
    onResetModalBackgroundFilters: resetModalBackgroundFilters,
  });
  const ordering = useGalleryOrdering({
    candidates,
    query,
    mode: orderMode,
    weeklyRanking,
    featuredTop: data.featuredTop,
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
    portraitPreferences,
    galleryBackgroundSearch,
  });

  useGalleryPendingModalTargetOpening({
    version,
    characters: data.characters,
    characterSequenceEntries,
    getGalleryModalRouteScope,
    consumePendingTarget: consumePendingModalTarget,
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
        void setFromHome(null);
      }
    }
  }, [fromHome, defaultVersion, version, router, setFromHome]);

  useEffect(() => {
    if (!initialShareToastMessage || initialShareToastRef.current === initialShareToastMessage) return;
    initialShareToastRef.current = initialShareToastMessage;
    showToast({ message: initialShareToastMessage, tone: 'error' });
  }, [initialShareToastMessage, showToast]);

  const changeVersion = useCallback((nextVersion: VersionKey) => {
    if (nextVersion === version) return;
    setDefaultVersion(nextVersion);
    router.replace(versionPath(nextVersion));
  }, [router, setDefaultVersion, version]);

  const changeOrderMode = useCallback((nextMode: GalleryOrderMode) => {
    if (nextMode === 'ranked') void applauseStore.refreshWeeklyRanking();
    void setOrderMode(nextMode);
  }, [applauseStore, setOrderMode]);

  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [isFilterPanelCollapsed, setIsFilterPanelCollapsed] = useSidebarState(false);
  const changeSidebar = setIsFilterPanelCollapsed;
  const canResetFilters = activeFilterCount > 0;
  const searchProgress = getCatalogSearchProgress(searchIndexState);
  const searchStatusLabel = searchProgress === 'initial-loading'
    ? '正在加载人物搜索数据'
    : searchProgress === 'updating'
      ? '人物搜索结果更新中'
      : searchIndexState.status === 'error'
        ? '搜索暂不可用'
        : undefined;
  const hasResultsState = searchIndexState.status === 'error'
    || candidates.length === 0;
  // 门控:水合帧与 ?fromHome 深链要等偏好就绪后才能渲染真实页面。门控打开的那一帧
  // 就是首屏揭示(卡片错落上浮),窗口结束后不再回放。
  const galleryPending = !hydrated
    || (fromHome === 'true' && (!isVersionHydrated || defaultVersion !== version));
  const revealPhase = useRevealPhase(galleryPending);

  if (!hydrated) {
    return <GalleryLoadingState />;
  }

  if (fromHome === 'true' && (!isVersionHydrated || defaultVersion !== version)) {
    return <GalleryLoadingState />;
  }

  return (
    <main
      className={`l-app-shell c-gallery-page${isFilterPanelCollapsed ? ' is-filter-panel-collapsed' : ''}${revealPhase === 'revealing' ? ` ${REVEAL_STATE_CLASS}` : ''}`}
      style={REVEAL_TIMINGS}
    >
      <PageScrollProgress label="人物列表浏览进度" />
      <CatalogSearchProgressStatus label={searchProgress ? searchStatusLabel : undefined} />
      <MobileShellChrome
        title="人物小全"
        search={{
          prefix: <SearchModeSwitch value={searchMode} onValueChange={setSearchMode} options={GALLERY_SEARCH_MODES} />,
          label: '搜索人物',
          value: query,
          onValueChange: setQuery,
          onIntent: preloadSearchIndex,
          placeholder: searchMode === 'keywords' ? '搜索姓名、别名、关键词…' : '搜索姓名、别名、关键词及正文…',
          resetLabel: '重置条件',
          onReset: resetFilters,
        }}
        menu={{
          label: '人物筛选、排序与设置',
          badgeCount: activeFilterCount,
          items: [
            {
              kind: 'custom',
              key: 'quick-toggles',
              content: (
                <div className="c-gallery-mobile-menu__quick-toggles" role="group" aria-label="人物快速选项">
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
                    label="只看收藏"
                  />
                </div>
              ),
            },
            {
              kind: 'custom',
              key: 'sort',
              content: (
                <SortModeControl
                  mode={orderMode}
                  rankingState={weeklyRanking.state}
                  onModeChange={changeOrderMode}
                />
              ),
            },
            { kind: 'separator', key: 'sort-rankings-separator' },
            {
              kind: 'action',
              key: 'rankings',
              label: '排行榜',
              icon: Trophy,
              onSelect: () => router.push(rankingsHref),
            },
            { kind: 'separator', key: 'rankings-filters-separator' },
            {
              kind: 'custom',
              key: 'filter-actions',
              content: (
                <MobileShellFilterMenuActions
                  activeFilterCount={activeFilterCount}
                  ariaLabel="人物筛选操作"
                  resetLabel="重置条件"
                  resetDisabled={!canResetFilters}
                  onOpenFilters={() => setFilterSheetOpen(true)}
                  onResetFilters={resetFilters}
                />
              ),
            },
            {
              kind: 'submenu',
              key: 'version',
              label: '版本',
              ariaLabel: `版本 ${VERSION_LABELS[version]}`,
              icon: ImageIcon,
              trailing: VERSION_LABELS[version],
              items: VERSION_SELECTOR_ORDER.map((item) => ({
                key: item,
                label: VERSION_LABELS[item],
                ariaLabel: `版本 ${VERSION_LABELS[item]}`,
                checked: item === version,
                onSelect: () => changeVersion(item),
              })),
            },
          ],
        }}
      />
      <Sheet open={filterSheetOpen} onOpenChange={setFilterSheetOpen}>
        <SheetContent side="bottom" showCloseButton={false} className="c-filter-sheet" aria-label="人物筛选">
          <SheetHeader>
            <SheetTitle>人物筛选</SheetTitle>
            <SheetDescription>
              {searchStatusLabel
                ?? `当前显示 ${candidates.length} / ${data.characters.length} 位人物`}
            </SheetDescription>
          </SheetHeader>
          <div className="c-filter-sheet__body c-scroll-region">
            <GalleryFilterControls
              genders={genders}
              onGendersChange={setGenders}
              worlds={worlds}
              onWorldsChange={setWorlds}
              realms={realms}
              onRealmsChange={setRealms}
              affiliations={affiliations}
              onAffiliationsChange={setAffiliations}
            />
          </div>
          <GalleryFilterSheetFooter
            canReset={canResetFilters}
            onReset={resetFilters}
          />
        </SheetContent>
      </Sheet>
      <header className="c-gallery-topbar">
        <Topbar>
          <button type="button" className="c-topbar__icon" aria-label={isFilterPanelCollapsed ? '展开人物筛选栏' : '收起人物筛选栏'}
            aria-controls="gallery-filter-panel" aria-expanded={!isFilterPanelCollapsed}
            onClick={() => changeSidebar((collapsed) => !collapsed)}>
            <Menu aria-hidden="true" />
          </button>
          <a className="c-topbar__brand" href="/">道渊 <em>WIKI</em></a>
          <TopbarMenu label="人物列表">
            <nav aria-label="道渊 WIKI 主导航">
              <WikiMainNavigationLink href={versionPath(version) as Route} aria-current="page"><Users aria-hidden="true" />人物列表</WikiMainNavigationLink>
              <WikiMainNavigationLink href={resolveLoreIndexPath(version)}><BookOpen aria-hidden="true" />设定集</WikiMainNavigationLink>
              <WikiMainNavigationLink href={resolveFortuneIndexPath(version)}><Sparkles aria-hidden="true" />气运库</WikiMainNavigationLink>
              <WikiMainNavigationLink href="/changelog"><History aria-hidden="true" />更新日志</WikiMainNavigationLink>
            </nav>
          </TopbarMenu>
          <div className="c-gallery-topbar__version"><VersionControl version={version} onVersionChange={changeVersion} /></div>
          <div className="c-topbar__search" role="search">
            <SearchModeSwitch value={searchMode} onValueChange={setSearchMode} options={GALLERY_SEARCH_MODES} />
            <input id="character-search" type="search" aria-label="搜索人物" value={query}
              onFocus={preloadSearchIndex} onChange={(event) => setQuery(event.target.value)}
              placeholder={searchMode === 'keywords' ? '搜索姓名、别名、关键词…' : '搜索姓名、别名、关键词及正文…'} />
          </div>
          <div className="c-topbar__actions">
            <WikiMainNavigationLink href={rankingsHref} className="c-topbar__icon" aria-label="排行榜"><Trophy aria-hidden="true" /></WikiMainNavigationLink>
            <ThemeToggle />
            <button type="button" className="c-topbar__icon" aria-label="设置" onClick={openSettings}><Settings aria-hidden="true" /></button>
            <a href="/workshop" className="c-topbar__exit" aria-label="道渊工坊"><Store aria-hidden="true" /><span>工坊</span><ArrowUpRight aria-hidden="true" /></a>
          </div>
        </Topbar>
      </header>
      <h1 className="c-gallery-title sr-only">《道渊》人物小全</h1>

      <div className="l-content-layout">
        <FilterPanel
          showSearch={false}
          query={query}
          onQueryChange={setQuery}
          onSearchIntent={preloadSearchIndex}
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
          onResetFilters={resetFilters}
          isCollapsed={isFilterPanelCollapsed}
          onCollapsedChange={changeSidebar}
        />

        <div
          className={`l-results-panel${hasResultsState ? ' l-results-panel--empty' : ''}`}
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
              version={version}
              favoriteNames={favoriteNames}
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
    </main>
  );
}
