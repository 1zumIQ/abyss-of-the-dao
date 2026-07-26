'use client';

import { Button } from '@daoyuan/ui/button';
import { useDeferredValue, useMemo } from 'react';
import { displayFortuneName } from '@daoyuan/catalog/fortune/domain';
import type { FortuneRecord } from '@daoyuan/catalog/fortune/domain';
import { Badge } from '@daoyuan/ui/badge';
import { MobileShellChrome } from '@daoyuan/ui/mobile-shell';
import { CatalogStickyPanel } from '@/shared/ui';
import { useFortunePage } from './FortunePageProvider';
import { FortuneDirectoryList } from './FortuneDirectory';
import { VirtualizedFortuneGrid } from './VirtualizedFortuneGrid';

export type FortuneSearchAdapter = (
  fortunes: readonly FortuneRecord[],
  query: string,
) => FortuneRecord[];

export function FortuneGallery({ searchFortunes }: { searchFortunes: FortuneSearchAdapter }) {
  const { data, selectedCategory, setSelectedCategory, selectedFortuneId, query, setQuery } = useFortunePage();

  const deferredQuery = useDeferredValue(query);
  const filtered = useMemo(() => {
    const categoryFortunes = selectedCategory === 'all'
      ? data.fortunes
      : data.fortunes.filter((fortune) => fortune.category === selectedCategory);

    return searchFortunes(categoryFortunes, deferredQuery);
  }, [data, deferredQuery, searchFortunes, selectedCategory]);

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

  return (
    <div className="c-fortune-gallery">
      <MobileShellChrome
        search={{
          label: '搜索气运',
          value: query,
          onValueChange: setQuery,
          placeholder: '搜索名称或效果',
        }}
        menu={{
          title: '气运分类',
          description: `当前显示 ${filtered.length} / ${data.stats.fortuneCount} 条气运`,
          badgeCount: activeFilterCount,
          content: (
            <div className="c-fortune-mobile-menu">
              <FortuneDirectoryList
                data={data}
                selectedCategory={selectedCategory}
                onSelect={setSelectedCategory}
              />
              <div className="c-fortune-mobile-menu__actions">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setSelectedCategory('all')}
                  disabled={activeFilterCount === 0}
                >
                  重置筛选
                </Button>
              </div>
            </div>
          ),
        }}
      />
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
