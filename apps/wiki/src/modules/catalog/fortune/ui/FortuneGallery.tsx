'use client';
import { FORTUNE_CATEGORY_LABEL_KEYS, messages } from './messages';
import { useTranslations } from '@daoyuan/i18n/react';

import { Button } from '@daoyuan/ui/button';
import { useMemo, useState } from 'react';
import { displayFortuneName } from '@daoyuan/catalog/fortune/domain';
import { Badge } from '@daoyuan/ui/badge';
import {
  MobileShellChrome,
  MobileShellFilterMenuActions,
} from '@daoyuan/ui/mobile-shell';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '@daoyuan/ui/drawer';
import { CatalogResultsState } from '@/shared/ui/CatalogResultsState';
import {
  CatalogSearchProgressStatus,
  CatalogStickyPanel,
} from '@/shared/ui/CatalogSearchControls';
import { LoadingSkeleton } from '@/shared/ui/LoadingSkeleton';
import { SearchHighlightedText } from '@/shared/ui/SearchHighlight';
import { useFortunePage } from './FortunePageProvider';
import { FortuneDirectoryList } from './FortuneDirectory';
import { VirtualizedFortuneGrid } from './VirtualizedFortuneGrid';
import { getCatalogSearchProgress } from '@/modules/catalog/search/client/use-catalog-search';
import { rankCatalogSearchItems } from '@/modules/catalog/search/core/ranking';

export function FortuneGallery() {
  const t = useTranslations(messages);
  const {
    data,
    selectedCategory,
    setSelectedCategory,
    selectedFortuneId,
    query,
    setQuery,
    descriptions,
    retryDescriptions,
    search,
    preloadSearch,
    retrySearch,
  } = useFortunePage();
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);

  const searchActive = Boolean(query.trim());
  const searchProgress = getCatalogSearchProgress(search);
  const searchProgressLabel = searchProgress === 'initial-loading'
    ? t('loadingFortuneSearch')
    : searchProgress === 'updating'
      ? t('updatingFortuneResults')
      : undefined;
  const searchHits = search.status === 'ready' ? search.hits : undefined;
  const filtered = useMemo(() => {
    const searchedFortunes = searchHits
      ? rankCatalogSearchItems(
        data.fortunes,
        searchHits,
        (fortune) => `fortune:${fortune.id}`,
      )
      : data.fortunes;
    return selectedCategory === 'all'
      ? searchedFortunes
      : searchedFortunes.filter(
        (fortune) => fortune.category === selectedCategory,
      );
  }, [
    data.fortunes,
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
  const canResetFilters = activeFilterCount > 0 || Boolean(query.trim());

  const mobileChrome = useMemo(() => (
    <MobileShellChrome
      title={t('fortuneLibrary')}
      search={{
        label: t('searchFortunes'),
        value: query,
        onValueChange: setQuery,
        onIntent: preloadSearch,
        placeholder: t('searchFortunesPlaceholder'),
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
                onOpenFilters={() => setCategorySheetOpen(true)}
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
  ), [activeFilterCount, canResetFilters, preloadSearch, query, setQuery, setSelectedCategory, t]);

  return (
    <div className="c-fortune-gallery">
      <CatalogSearchProgressStatus label={searchProgressLabel} />
      {mobileChrome}
      <Drawer open={categorySheetOpen} onOpenChange={setCategorySheetOpen}>
        <DrawerContent
          showCloseButton={false}
          className="c-mobile-sheet"
          aria-label={t('fortuneCategories')}
        >
          <DrawerHeader className="c-mobile-sheet__header">
            <DrawerTitle>{t('fortuneCategories')}</DrawerTitle>
            <DrawerDescription>
              {searchActive && search.status === 'error'
                ? t('searchIndexFailed')
                : searchProgressLabel
                  ?? t('visibleFortuneCount', { p0: filtered.length, p1: data.stats.fortuneCount })}
            </DrawerDescription>
          </DrawerHeader>
          <div className="c-mobile-sheet__body c-fortune-mobile-menu c-scroll-region" data-vaul-no-drag>
            <FortuneDirectoryList
              data={data}
              selectedCategory={selectedCategory}
              onSelect={(category) => {
                setSelectedCategory(category);
                setCategorySheetOpen(false);
              }}
            />
            <div className="c-fortune-mobile-menu__actions">
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setSelectedCategory('all');
                  setCategorySheetOpen(false);
                }}
                disabled={activeFilterCount === 0}
              >
                {t('resetFilters')}</Button>
            </div>
          </div>
        </DrawerContent>
      </Drawer>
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
          <div className="c-fortune-detail-panel__content">
            <div className="c-fortune-detail-panel__header">
              <h3 className="c-fortune-detail-panel__title">
                <SearchHighlightedText text={displayFortuneName(selectedFortune.name)} />
              </h3>
              <div className="c-fortune-detail-panel__badges">
                <Badge variant="secondary">
                  <SearchHighlightedText text={t(FORTUNE_CATEGORY_LABEL_KEYS[selectedFortune.category])} />
                </Badge>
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
      className="c-empty-state"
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
