'use client';

import { Button } from '@daoyuan/ui/button';
import { useDeferredValue, useMemo, useState } from 'react';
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
import {
  CatalogResultsState,
  CatalogStickyPanel,
  LoadingSkeleton,
} from '@/shared/ui';
import type { FortuneSummaryRecord } from '@/modules/catalog/fortune/contracts';
import { useFortunePage } from './FortunePageProvider';
import { FortuneDirectoryList } from './FortuneDirectory';
import { VirtualizedFortuneGrid } from './VirtualizedFortuneGrid';

export type FortuneSearchAdapter = (
  fortunes: readonly FortuneSummaryRecord[],
  query: string,
  descriptions: ReadonlyMap<number, string>,
) => FortuneSummaryRecord[];

export function FortuneGallery({ searchFortunes }: { searchFortunes: FortuneSearchAdapter }) {
  const {
    data,
    selectedCategory,
    setSelectedCategory,
    selectedFortuneId,
    query,
    setQuery,
    descriptions,
    preloadDescriptions,
    retryDescriptions,
  } = useFortunePage();
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);

  const deferredQuery = useDeferredValue(query);
  const effectiveQuery = query.trim() ? deferredQuery : '';
  const searchActive = Boolean(effectiveQuery.trim());
  const filtered = useMemo(() => {
    const categoryFortunes = selectedCategory === 'all'
      ? data.fortunes
      : data.fortunes.filter((fortune) => fortune.category === selectedCategory);

    if (!searchActive) return categoryFortunes;
    if (descriptions.status !== 'ready') return [];
    return searchFortunes(categoryFortunes, effectiveQuery, descriptions.byFortuneId);
  }, [
    data.fortunes,
    descriptions,
    effectiveQuery,
    searchActive,
    searchFortunes,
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
  const searchPending = searchActive
    && descriptions.status !== 'ready'
    && descriptions.status !== 'error';

  function resetFilters() {
    setQuery('');
    setSelectedCategory('all');
  }

  return (
    <div className="c-fortune-gallery">
      <MobileShellChrome
        title="气运库"
        search={{
          label: '搜索气运',
          value: query,
          onValueChange: setQuery,
          onIntent: preloadDescriptions,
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
              {searchActive && descriptions.status === 'error'
                ? '效果描述加载失败，搜索暂不可用'
                : searchPending
                ? '正在准备搜索结果…'
                : `当前显示 ${filtered.length} / ${data.stats.fortuneCount} 条气运`}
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
        {searchPending ? (
          <FortuneSearchResultsState state="loading" />
        ) : searchActive && descriptions.status === 'error' ? (
          <FortuneSearchResultsState
            state="error"
            recoverable={descriptions.recoverable}
            onRetry={retryDescriptions}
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
                  <h2 id={`fortune-category-title-${group.id}`}>{group.label}</h2>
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
              <h3 className="c-fortune-detail-panel__title">{displayFortuneName(selectedFortune.name)}</h3>
              <div className="c-fortune-detail-panel__badges">
                <Badge variant="secondary">{selectedFortune.categoryLabel}</Badge>
                <Badge variant="outline">#{selectedFortune.id}</Badge>
              </div>
            </div>
            {descriptions.status === 'ready' ? (
              descriptions.byFortuneId.has(selectedFortune.id) ? (
                <p className="c-fortune-detail-panel__description">
                  {descriptions.byFortuneId.get(selectedFortune.id)}
                </p>
              ) : (
                <p className="c-fortune-detail-panel__description-error" role="alert">
                  该气运的效果描述暂不可用。
                </p>
              )
            ) : descriptions.status === 'error' ? (
              searchActive ? (
                <p className="c-fortune-detail-panel__description-error">
                  效果描述加载失败，请先在搜索区域恢复数据。
                </p>
              ) : (
                <FortuneDetailError
                  message={descriptions.recoverable
                    ? '效果描述加载失败。'
                    : '效果描述与当前页面不一致，请刷新页面后再试。'}
                  onRetry={descriptions.recoverable
                    ? retryDescriptions
                    : undefined}
                  retryLabel="重新加载气运详情"
                />
              )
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
  | { state: 'loading' | 'empty' }
  | {
      state: 'error';
      recoverable: boolean;
      onRetry: () => void;
    };

function FortuneSearchResultsState(props: FortuneSearchResultsStateProps) {
  const isError = props.state === 'error';
  const title = props.state === 'loading'
    ? '正在载入效果描述，以完成搜索…'
    : isError
      ? '气运搜索暂不可用'
      : '没有匹配的气运';
  const description = props.state === 'loading'
    ? '搜索结果会在效果描述加载完成后一次显示。'
    : isError
      ? props.recoverable
        ? '效果描述加载失败，暂时无法完成搜索。'
        : '效果描述与当前页面不一致，请刷新页面后再试。'
      : '换一个关键词或选择其他分类。';

  return (
    <CatalogResultsState
      className="c-empty-state"
      role={isError ? 'alert' : 'status'}
      ariaLive="polite"
      titleId={`fortune-search-${props.state}-title`}
      title={title}
      description={description}
      action={isError && props.recoverable ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={props.onRetry}
        >
          重新加载搜索数据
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
