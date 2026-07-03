'use client';

import { useDeferredValue, useMemo } from 'react';
import { Search, SlidersHorizontal } from 'lucide-react';
import type { FortuneData } from '../domain/fortune';
import { displayFortuneName } from '../domain/fortune';
import { Input } from './ui/input';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from './ui/sheet';
import { useFortunePage } from './FortunePageProvider';
import { FortuneDirectoryList } from './FortuneDirectory';
import { VirtualizedFortuneGrid } from './VirtualizedFortuneGrid';

type FortuneGalleryProps = {
  data: FortuneData;
};

export function FortuneGallery({ data }: FortuneGalleryProps) {
  const { selectedCategory, setSelectedCategory, selectedFortuneId, query, setQuery } = useFortunePage();
  const deferredQuery = useDeferredValue(query);
  const normalizedQuery = deferredQuery.trim().toLowerCase();

  const filtered = useMemo(() => {
    return data.fortunes.filter((fortune) => {
      const matchesCategory = selectedCategory === 'all' || fortune.category === selectedCategory;
      if (!matchesCategory) return false;
      if (!normalizedQuery) return true;
      return `${fortune.name}\n${fortune.description}\n${fortune.categoryLabel}`.toLowerCase().includes(normalizedQuery);
    });
  }, [data.fortunes, normalizedQuery, selectedCategory]);

  const groupedFortunes = useMemo(() => {
    return data.categories
      .map((category) => ({
        ...category,
        fortunes: filtered.filter((fortune) => fortune.category === category.id),
      }))
      .filter((category) => category.fortunes.length > 0);
  }, [data.categories, filtered]);

  const selectedFortune = useMemo(() => {
    if (selectedFortuneId === null) return null;
    return data.fortunes.find((fortune) => fortune.id === selectedFortuneId) ?? null;
  }, [data.fortunes, selectedFortuneId]);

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

      <aside className="c-fortune-detail-panel" aria-label="气运详情" aria-live="polite">
        <div className="c-fortune-detail-panel__toolbar">
          <div className="c-fortune-detail-panel__search">
            <Search aria-hidden="true" className="c-fortune-detail-panel__search-icon" />
            <Input
              type="search"
              aria-label="搜索气运"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索名称或效果"
            />
          </div>
          <div className="c-fortune-detail-panel__filter">
            <Sheet>
              <SheetTrigger asChild>
                <Button type="button" variant="outline" size="sm" className="c-fortune-detail-panel__filter-trigger">
                  <SlidersHorizontal aria-hidden="true" />
                  筛选
                  {activeFilterCount > 0 ? <Badge variant="secondary">{activeFilterCount}</Badge> : null}
                </Button>
              </SheetTrigger>
              <SheetContent side="bottom" showCloseButton={false} className="c-fortune-filter-sheet">
                <SheetHeader>
                  <SheetTitle>气运分类</SheetTitle>
                  <SheetDescription>
                    当前显示 {filtered.length} / {data.stats.fortuneCount} 条气运
                  </SheetDescription>
                </SheetHeader>
                <div className="c-fortune-filter-sheet__body">
                  <FortuneDirectoryList
                    data={data}
                    selectedCategory={selectedCategory}
                    onSelect={setSelectedCategory}
                  />
                </div>
                <SheetFooter className="c-fortune-filter-sheet__footer">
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
                </SheetFooter>
              </SheetContent>
            </Sheet>
          </div>
          <div className="c-fortune-detail-panel__count">
            <Badge variant="outline">{filtered.length} / {data.stats.fortuneCount}</Badge>
          </div>
        </div>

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
      </aside>
    </div>
  );
}
