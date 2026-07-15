'use client';

import { useDeferredValue, useMemo } from 'react';
import { displayFortuneName } from '@/modules/catalog/fortune/domain';
import { buildSearchText, filterBySearchText, normalizeSearchQuery } from '@/modules/catalog/search';
import { CatalogMobileToolbar, CatalogStickyPanel } from './CatalogSearchControls';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { SheetClose } from './ui/sheet';
import { useFortunePage } from './FortunePageProvider';
import { FortuneDirectoryList } from './FortuneDirectory';
import { VirtualizedFortuneGrid } from './VirtualizedFortuneGrid';

function FortuneGallerySkeleton() {
  return (
    <div className="c-fortune-gallery" aria-busy="true">
      <div className="c-fortune-gallery__groups">
        {Array.from({ length: 3 }, (_, groupIndex) => (
          <section className="c-fortune-group" key={groupIndex} aria-hidden="true">
            <div className="c-fortune-group__header">
              <span className="c-loading-skeleton c-loading-skeleton--group-title" />
              <span className="c-loading-skeleton c-loading-skeleton--badge c-loading-skeleton--badge-short" />
            </div>
            <div className="c-fortune-virtual-grid c-fortune-virtual-grid--static">
              {Array.from({ length: 8 }, (_, cardIndex) => (
                <span
                  key={cardIndex}
                  className="c-loading-skeleton"
                  style={{ minHeight: '3rem' }}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
      <CatalogStickyPanel label="气运详情" className="c-fortune-detail-panel">
        <div className="c-fortune-detail-panel__empty">
          <span className="c-fortune-detail-panel__empty-icon">✦</span>
          <p>正在加载气运库…</p>
        </div>
      </CatalogStickyPanel>
    </div>
  );
}

export function FortuneGallery() {
  const { data, selectedCategory, setSelectedCategory, selectedFortuneId, query, setQuery } = useFortunePage();

  const deferredQuery = useDeferredValue(query);
  const normalizedQuery = normalizeSearchQuery(deferredQuery);

  const filtered = useMemo(() => {
    if (!data) return [];
    const categoryFortunes = selectedCategory === 'all'
      ? data.fortunes
      : data.fortunes.filter((fortune) => fortune.category === selectedCategory);

    return filterBySearchText(
      categoryFortunes,
      normalizedQuery,
      (fortune) => buildSearchText([fortune.name, fortune.description, fortune.categoryLabel]),
    );
  }, [data, normalizedQuery, selectedCategory]);

  const groupedFortunes = useMemo(() => {
    if (!data) return [];
    return data.categories
      .map((category) => ({
        ...category,
        fortunes: filtered.filter((fortune) => fortune.category === category.id),
      }))
      .filter((category) => category.fortunes.length > 0);
  }, [data, filtered]);

  const selectedFortune = useMemo(() => {
    if (!data || selectedFortuneId === null) return null;
    return data.fortunes.find((fortune) => fortune.id === selectedFortuneId) ?? null;
  }, [data, selectedFortuneId]);

  if (!data) return <FortuneGallerySkeleton />;

  const activeFilterCount = selectedCategory === 'all' ? 0 : 1;

  return (
    <div className="c-fortune-gallery">
      <div className="c-fortune-gallery__groups">
        {groupedFortunes.length > 0 ? (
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
          <div className="c-empty-state" role="status">
            <h2>没有匹配的气运</h2>
            <p>换一个关键词或选择其他分类。</p>
          </div>
        )}
      </div>

      <CatalogStickyPanel label="气运详情" className="c-fortune-detail-panel" aria-live="polite">
        <CatalogMobileToolbar
          query={query}
          onQueryChange={setQuery}
          searchLabel="搜索气运"
          searchPlaceholder="搜索名称或效果"
          filterLabel="筛选"
          activeFilterCount={activeFilterCount}
          status={<Badge variant="outline">{filtered.length} / {data.stats.fortuneCount}</Badge>}
          sheetTitle="气运分类"
          sheetDescription={`当前显示 ${filtered.length} / ${data.stats.fortuneCount} 条气运`}
          className="c-fortune-detail-panel__toolbar"
          searchClassName="c-fortune-detail-panel__search"
          filterClassName="c-fortune-detail-panel__filter"
          filterTriggerClassName="c-fortune-detail-panel__filter-trigger"
          statusClassName="c-fortune-detail-panel__count"
          sheetClassName="c-fortune-filter-sheet"
          sheetBodyClassName="c-fortune-filter-sheet__body"
          sheetFooterClassName="c-fortune-filter-sheet__footer"
          footer={(
            <>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setSelectedCategory('all')}
                disabled={activeFilterCount === 0}
              >
                重置筛选
              </Button>
              <SheetClose asChild>
                <Button type="button">完成</Button>
              </SheetClose>
            </>
          )}
        >
          <FortuneDirectoryList
            data={data}
            selectedCategory={selectedCategory}
            onSelect={setSelectedCategory}
          />
        </CatalogMobileToolbar>

        {selectedFortune ? (
          <div className="c-fortune-detail-panel__content">
            <div className="c-fortune-detail-panel__header">
              <h3 className="c-fortune-detail-panel__title">{displayFortuneName(selectedFortune.name)}</h3>
              <div className="c-fortune-detail-panel__badges">
                <Badge variant="secondary">{selectedFortune.categoryLabel}</Badge>
                <Badge variant="outline">#{selectedFortune.id}</Badge>
              </div>
            </div>
            <p className="c-fortune-detail-panel__description">{selectedFortune.description}</p>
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
