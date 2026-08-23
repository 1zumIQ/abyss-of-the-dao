'use client';

import { Button } from '@daoyuan/ui/button';
import { useMemo, useState } from 'react';
import { displayFortuneName } from '@daoyuan/catalog/fortune/domain';
import { Badge } from '@daoyuan/ui/badge';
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
import { rankCatalogSearchItems } from '@/modules/catalog/search/client/ranking';

export function FortuneGallery() {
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
    ? '正在加载气运搜索数据'
    : searchProgress === 'updating'
      ? '气运搜索结果更新中'
      : undefined;
  const filtered = useMemo(() => {
    const searchedFortunes = search.status === 'ready'
      ? rankCatalogSearchItems(
        data.fortunes,
        search.hits,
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
    search,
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

  function resetFilters() {
    setQuery('');
    setSelectedCategory('all');
  }

  return (
    <div className="c-fortune-gallery">
      <CatalogSearchProgressStatus label={searchProgressLabel} />
      <MobileShellChrome
        title="气运库"
        search={{
          label: '搜索气运',
          value: query,
          onValueChange: setQuery,
          onIntent: preloadSearch,
          placeholder: '搜索名称或效果',
        }}
        menu={{
          label: '气运分类与设置',
          badgeCount: activeFilterCount,
          items: [
            {
              kind: 'custom',
              key: 'filter-actions',
              content: (
                <MobileShellFilterMenuActions
                  activeFilterCount={activeFilterCount}
                  ariaLabel="气运筛选操作"
                  resetDisabled={!canResetFilters}
                  onOpenFilters={() => setCategorySheetOpen(true)}
                  onResetFilters={resetFilters}
                />
              ),
            },
          ],
        }}
      />
      <Sheet open={categorySheetOpen} onOpenChange={setCategorySheetOpen}>
        <SheetContent
          side="bottom"
          showCloseButton={false}
          className="c-mobile-sheet"
          aria-label="气运分类"
        >
          <SheetHeader>
            <SheetTitle>气运分类</SheetTitle>
            <SheetDescription>
              {searchActive && search.status === 'error'
                ? '搜索索引加载失败，搜索暂不可用'
                : searchProgressLabel
                  ?? `当前显示 ${filtered.length} / ${data.stats.fortuneCount} 条气运`}
            </SheetDescription>
          </SheetHeader>
          <div className="c-mobile-sheet__body c-fortune-mobile-menu c-scroll-region">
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
                重置筛选
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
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
                    <SearchHighlightedText text={group.label} />
                  </h2>
                  <span>{group.fortunes.length} 条</span>
                </div>
              )}
              <VirtualizedFortuneGrid fortunes={group.fortunes} />
            </section>
          ))
        ) : (
          <FortuneSearchResultsState state="empty" />
        )}
      </div>

      <CatalogStickyPanel label="气运详情" className="c-fortune-detail-panel" aria-live="polite">
        {selectedFortune ? (
          <div className="c-fortune-detail-panel__content">
            <div className="c-fortune-detail-panel__header">
              <h3 className="c-fortune-detail-panel__title">
                <SearchHighlightedText text={displayFortuneName(selectedFortune.name)} />
              </h3>
              <div className="c-fortune-detail-panel__badges">
                <Badge variant="secondary">
                  <SearchHighlightedText text={selectedFortune.categoryLabel} />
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
                  该气运的效果描述暂不可用。
                </p>
              )
            ) : descriptions.status === 'error' ? (
              <FortuneDetailError
                message={descriptions.recoverable
                  ? '效果描述加载失败。'
                  : '效果描述与当前页面不一致，请刷新页面后再试。'}
                onRetry={descriptions.recoverable
                  ? retryDescriptions
                  : undefined}
                retryLabel="重新加载气运详情"
              />
            ) : (
              <FortuneDetailLoading message="正在加载效果描述…" />
            )}
          </div>
        ) : (
          <div className="c-fortune-detail-panel__empty">
            <span className="c-fortune-detail-panel__empty-icon">✦</span>
            <p>选择或悬停气运条目查看详情</p>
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
  const isError = props.state === 'error';
  const title = isError
    ? '气运搜索暂不可用'
    : '没有匹配的气运';
  const description = isError
    ? props.recoverable
      ? '搜索索引加载失败，暂时无法完成搜索。'
      : '搜索索引与当前页面不一致，请刷新页面后再试。'
    : '换一个关键词或选择其他分类。';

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
          {props.recoverable ? '重新加载搜索数据' : '刷新页面'}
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
        <LoadingSkeleton className="c-loading-skeleton--fortune-description" />
        <LoadingSkeleton className="c-loading-skeleton--fortune-description c-loading-skeleton--fortune-description-short" />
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
