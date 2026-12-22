'use client';
import { FORTUNE_CATEGORY_LABEL_KEYS, messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';

import { Button } from '@daoyuan/ui/button';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { displayFortuneName } from '@daoyuan/content/fortune/domain';
import { Badge } from '@daoyuan/ui/badge';
import {
  MobileShellChrome,
  MobileShellFilterMenuActions,
} from '@daoyuan/ui/mobile-shell';
import { DrawerClose } from '@daoyuan/ui/drawer';
import { FilterSheet } from '@daoyuan/ui/filter-sheet';
import { CatalogResultsState } from '@/shared/shell/CatalogResultsState';
import { CatalogSearchProgressStatus, CatalogStickyPanel } from '@/shared/search/CatalogSearchControls';
import { LoadingSkeleton } from '@/shared/shell/LoadingSkeleton';
import { SearchHighlightedText } from '@/shared/search/SearchHighlight';
import { useFortunePage, useFortuneSearchInput } from "./FortunePageProvider";
import { FortuneDirectoryList } from "./FortuneDirectory";
import { VirtualizedFortuneGrid } from "./VirtualizedFortuneGrid";
import { getCatalogSearchProgress } from '@/shared/search/use-catalog-search';
import { createCatalogSearchRanker } from '@daoyuan/search/ranking';

function fortuneSearchKey(fortune: { id: number }): string {
  return `fortune:${fortune.id}`;
}

/**
 * The mobile chrome's search field shows the typed query: it alone re-renders
 * on a keystroke, while the gallery follows the deferred query.
 */
const FortuneMobileChrome = memo(function FortuneMobileChrome({
  activeFilterCount,
  onOpenFilters,
}: Readonly<{ activeFilterCount: number; onOpenFilters: (returnFocus: () => void) => void }>) {
  const t = useTranslations(messages);
  const { data, setSelectedCategory, preloadSearch } = useFortunePage();
  const { query, setQuery } = useFortuneSearchInput();
  const canResetFilters = activeFilterCount > 0 || Boolean(query.trim());

  return (
    <MobileShellChrome
      title={t('fortuneLibrary')}
      search={{
        label: t('searchFortunes'),
        value: query,
        onValueChange: setQuery,
        onIntent: preloadSearch,
        placeholder: t(data.stats.byCategory.tiandao || data.stats.byCategory.jiuqi ? 'companionSearch' : 'searchFortunesPlaceholder'),
      }}
      menu={{
        label: t('fortuneCategoriesSettings'),
        badgeCount: activeFilterCount,
        items: [
          {
            kind: 'custom',
            key: 'filter-actions',
            content: (
              <MobileShellFilterMenuActions
                activeFilterCount={activeFilterCount}
                ariaLabel={t('fortuneFilterActions')}
                resetDisabled={!canResetFilters}
                onOpenFilters={onOpenFilters}
                onResetFilters={() => {
                  setQuery('');
                  setSelectedCategory('all');
                }}
              />
            ),
          },
        ],
      }}
    />
  );
});

export function FortuneGallery() {
  const t = useTranslations(messages);
  const {
    data,
    selectedCategory,
    setSelectedCategory,
    selectedFortuneId,
    searchQuery,
    setQuery,
    descriptions,
    retryDescriptions,
    search,
    retrySearch,
  } = useFortunePage();
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);
  const returnFocusRef = useRef<(() => void) | null>(null);
  const openCategorySheet = useCallback((returnFocus: () => void) => {
    returnFocusRef.current = returnFocus;
    setCategorySheetOpen(true);
  }, []);

  const searchActive = Boolean(searchQuery.trim());
  const searchProgress = getCatalogSearchProgress(search);
  const searchProgressLabel = searchProgress === 'initial-loading'
    ? t('loadingFortuneSearch')
    : searchProgress === 'updating'
      ? t('updatingFortuneResults')
      : undefined;
  const searchHits = search.status === 'ready' ? search.hits : undefined;
  const rankFortunes = useMemo(
    () => createCatalogSearchRanker(data.fortunes, fortuneSearchKey),
    [data.fortunes],
  );
  const filtered = useMemo(() => {
    const searchedFortunes = searchHits
      ? rankFortunes(searchHits)
      : data.fortunes;
    return selectedCategory === 'all'
      ? searchedFortunes
      : searchedFortunes.filter(
        (fortune) => fortune.category === selectedCategory,
      );
  }, [
    data.fortunes,
    rankFortunes,
    searchHits,
    selectedCategory,
  ]);

  const groupedFortunes = useMemo(() => {
    return data.categories
      .map((category) => ({
        ...category,
        fortunes: filtered.filter((fortune) => fortune.category === category.id),
      }))
      .filter((category) => category.fortunes.length > 0);
  }, [data, filtered]);

  const selectedFortune = useMemo(() => {
    if (selectedFortuneId === null) return null;
    return data.fortunes.find((fortune) => fortune.id === selectedFortuneId) ?? null;
  }, [data, selectedFortuneId]);

  const activeFilterCount = selectedCategory === 'all' ? 0 : 1;
  const canResetFilters = activeFilterCount > 0 || Boolean(searchQuery.trim());

  return (
    <div className="c-fortune-gallery">
      <CatalogSearchProgressStatus label={searchProgressLabel} />
      <FortuneMobileChrome
        activeFilterCount={activeFilterCount}
        onOpenFilters={openCategorySheet}
      />
      <FilterSheet
        open={categorySheetOpen}
        onOpenChange={setCategorySheetOpen}
        title={t('fortuneCategories')}
        description={searchActive && search.status === 'error'
          ? t('searchIndexFailed')
          : searchProgressLabel ?? t('visibleFortuneCount', { p0: filtered.length, p1: data.stats.fortuneCount })}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocusRef.current?.();
          returnFocusRef.current = null;
        }}
        footer={<>
          <Button type="button" variant="outline" disabled={!canResetFilters} onClick={() => { setQuery(''); setSelectedCategory('all'); }}>{t('resetFilters')}</Button>
          <DrawerClose asChild><Button>{t('showResults', { count: filtered.length })}</Button></DrawerClose>
        </>}
      >
        <div className="c-fortune-mobile-menu">
          <FortuneDirectoryList data={data} selectedCategory={selectedCategory} onSelect={setSelectedCategory} />
        </div>
      </FilterSheet>
      <div className="c-fortune-gallery__groups">
        {searchActive && search.status === 'error' ? (
          <FortuneSearchResultsState
            state="error"
            recoverable={search.recoverable}
            onRetry={retrySearch}
            onReload={() => window.location.reload()}
          />
        ) : groupedFortunes.length > 0 ? (
          groupedFortunes.map((group) => (
            <section
              id={`fortune-category-${group.id}`}
              className="c-fortune-group"
              key={group.id}
              aria-labelledby={`fortune-category-title-${group.id}`}
            >
              {selectedCategory === 'all' && (
                <div className="c-fortune-group__header">
                  <h2 id={`fortune-category-title-${group.id}`}>
                    <SearchHighlightedText text={t(FORTUNE_CATEGORY_LABEL_KEYS[group.id])} />
                  </h2>
                  <span>{group.fortunes.length} {t('entryUnit')}</span>
                </div>
              )}
              <VirtualizedFortuneGrid fortunes={group.fortunes} />
            </section>
          ))
        ) : (
          <FortuneSearchResultsState state="empty" />
        )}
      </div>

      <CatalogStickyPanel label={t('fortuneDetails')} className="c-fortune-detail-panel" aria-live="polite">
        {selectedFortune ? (
          <div className="c-fortune-detail-panel__content" key={selectedFortune.id}>
            <div className="c-fortune-detail-panel__header">
              <h3 className="c-fortune-detail-panel__title">
                <SearchHighlightedText text={displayFortuneName(selectedFortune.name)} />
              </h3>
              <div className="c-fortune-detail-panel__badges">
                <Badge variant="secondary">
                  <SearchHighlightedText text={t(FORTUNE_CATEGORY_LABEL_KEYS[selectedFortune.category])} />
                </Badge>
                {selectedFortune.spiritRoot && (
                  <>
                    <Badge variant="outline">
                      <SearchHighlightedText text={selectedFortune.spiritRoot} />
                    </Badge>
                    <Badge variant="outline">{t('oneUse')}</Badge>
                  </>
                )}
                <Badge variant="outline">#{selectedFortune.id}</Badge>
              </div>
            </div>
            {descriptions.status === 'ready' ? (
              descriptions.byFortuneId.has(selectedFortune.id) ? (
                <p className="c-fortune-detail-panel__description">
                  <SearchHighlightedText
                    text={descriptions.byFortuneId.get(selectedFortune.id) ?? ''}
                  />
                </p>
              ) : (
                <p className="c-fortune-detail-panel__description-error" role="alert">
                  {t('fortuneEffectUnavailable')}</p>
              )
            ) : descriptions.status === 'error' ? (
              <FortuneDetailError
                message={descriptions.recoverable
                  ? t('fortuneEffectFailed')
                  : t('fortuneEffectMismatch')}
                onRetry={descriptions.recoverable
                  ? retryDescriptions
                  : undefined}
                retryLabel={t('reloadFortuneDetails')}
              />
            ) : (
              <FortuneDetailLoading message={t('loadingFortuneEffect')} />
            )}
          </div>
        ) : (
          <div className="c-fortune-detail-panel__empty">
            <span className="c-fortune-detail-panel__empty-icon">✦</span>
            <p>{t('fortuneSelectionHelp')}</p>
          </div>
        )}
      </CatalogStickyPanel>
    </div>
  );
}

type FortuneSearchResultsStateProps =
  | { state: 'empty' }
  | {
      state: 'error';
      recoverable: boolean;
      onRetry: () => void;
      onReload: () => void;
    };

function FortuneSearchResultsState(props: FortuneSearchResultsStateProps) {
  const t = useTranslations(messages);
  const isError = props.state === 'error';
  const title = isError
    ? t('fortuneSearchUnavailable')
    : t('noMatchingFortunes');
  const description = isError
    ? props.recoverable
      ? t('searchIndexSearchFailed')
      : t('searchIndexMismatch')
    : t('tryKeywordOrCategory');

  return (
    <CatalogResultsState
      role={isError ? 'alert' : 'status'}
      ariaLive="polite"
      titleId={`fortune-search-${props.state}-title`}
      title={title}
      description={description}
      action={isError ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={props.recoverable ? props.onRetry : props.onReload}
        >
          {props.recoverable ? t('reloadSearchData') : t('refreshPage')}
        </Button>
      ) : null}
    />
  );
}

function FortuneDetailLoading({ message }: { message: string }) {
  return (
    <div
      className="c-fortune-description-state c-fortune-description-state--loading c-fortune-description-state--detail"
      role="status"
      aria-live="polite"
    >
      <span className="sr-only">{message}</span>
      <div className="c-fortune-description-state__skeletons" aria-hidden="true">
        <LoadingSkeleton className="c-skeleton--fortune-description" />
        <LoadingSkeleton className="c-skeleton--fortune-description c-skeleton--fortune-description-short" />
      </div>
    </div>
  );
}

function FortuneDetailError({
  message,
  onRetry,
  retryLabel,
}: {
  message: string;
  onRetry?: () => void;
  retryLabel: string;
}) {
  return (
    <div
      className="c-fortune-description-state c-fortune-description-state--error"
      role="alert"
    >
      <p>{message}</p>
      {onRetry ? (
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          {retryLabel}
        </Button>
      ) : null}
    </div>
  );
}
