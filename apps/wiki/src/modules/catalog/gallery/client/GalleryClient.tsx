'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  BookOpen,
  History,
  ImageIcon,
  Menu,
  Settings,
  Sparkles,
  Store,
  X,
} from 'lucide-react';
import { ActionDrawer } from '@/shared/ui/ActionDrawer';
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
  PUBLISHED_VERSION_KEYS,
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
import { useGalleryFilters } from './use-gallery-filters';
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
  const searchParams = useSearchParams();
  const fromHome = searchParams.get('fromHome');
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

  const changeOrderMode = useCallback((nextMode: GalleryOrderMode) => {
    if (nextMode === 'ranked') void applauseStore.refreshWeeklyRanking();
    void setOrderMode(nextMode);
  }, [applauseStore, setOrderMode]);

  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const canResetFilters = activeFilterCount > 0;
  const searchProgress = getCatalogSearchProgress(searchIndexState);
  const searchStatusLabel = searchProgress === 'initial-loading'
    ? '人物全文索引加载中'
    : searchProgress === 'updating'
      ? '人物搜索结果更新中'
      : searchIndexState.status === 'error'
        ? '搜索暂不可用'
        : undefined;
  const hasResultsState = searchIndexState.status === 'error'
    || candidates.length === 0;

  if (!hydrated) {
    return <GalleryLoadingState stageOnly />;
  }

  if (fromHome === 'true' && (!isVersionHydrated || defaultVersion !== version)) {
    return <GalleryLoadingState />;
  }

  return (
    <main className="l-app-shell">
      <CatalogSearchProgressStatus label={searchProgress ? searchStatusLabel : undefined} />
      <MobileShellChrome
        title="人物小全"
        search={{
          label: '搜索人物',
          value: query,
          onValueChange: setQuery,
          onIntent: preloadSearchIndex,
          placeholder: '搜索姓名、别名、宗门/势力、设定...',
          resetLabel: '重置条件',
          onReset: resetFilters,
        }}
        menu={{
          label: '人物排序、筛选与设置',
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
            { kind: 'separator', key: 'filters-separator' },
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
      <header className="c-page-header">
        <div className="c-page-header__copy">
          <h1>《道渊》人物小全</h1>
        </div>
        <div className="c-page-header__version-control">
          <ThemeToggle className="shrink-0" />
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
                <WikiMainNavigationLink
                  href={resolveLoreIndexPath(version)}
                  className="c-page-header__utility-link"
                  title="设定集"
                  aria-label="设定集"
                >
                  <BookOpen className="h-4.5 w-4.5" />
                </WikiMainNavigationLink>
                <WikiMainNavigationLink
                  href={resolveFortuneIndexPath(version)}
                  className="c-page-header__utility-link"
                  title="气运库"
                  aria-label="气运库"
                >
                  <Sparkles className="h-4.5 w-4.5" />
                </WikiMainNavigationLink>
                <WikiMainNavigationLink
                  href="/changelog"
                  className="c-page-header__utility-link"
                  title="更新日志"
                  aria-label="更新日志"
                >
                  <History className="h-4.5 w-4.5" />
                </WikiMainNavigationLink>
                <a
                  href="/workshop"
                  className="c-page-header__utility-link"
                  title="创意工坊"
                  aria-label="创意工坊"
                  onClick={closeDrawer}
                >
                  <Store className="h-4.5 w-4.5" />
                </a>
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
