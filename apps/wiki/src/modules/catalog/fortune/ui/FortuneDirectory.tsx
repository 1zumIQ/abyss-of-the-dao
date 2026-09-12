'use client';

import { useFortunePage } from './FortunePageProvider';
import type { FortuneCategorySummary } from '@daoyuan/catalog/fortune/domain';
import type { FortuneSummaryData } from '@/modules/catalog/fortune/contracts';
import { CatalogSearchField } from '@/shared/ui/CatalogSearchControls';
import { getCatalogSearchProgress } from '@/modules/catalog/search/client/use-catalog-search';

export function FortuneDirectory() {
  const {
    data,
    selectedCategory,
    setSelectedCategory,
    query,
    setQuery,
    search,
    preloadSearch,
  } = useFortunePage();
  const searchProgress = getCatalogSearchProgress(search);
  const countLabel = searchProgress === 'initial-loading'
    ? '搜索数据加载中'
    : searchProgress === 'updating'
      ? '结果更新中'
      : `${data.stats.fortuneCount} 条`;

  return (
    <aside id="fortune-directory" className="c-grid-reflow-sidebar c-character-detail__portrait-panel c-fortune-directory c-fortune-directory--desktop c-scroll-region">
      <div className="c-fortune-directory__heading">
        <span>气运分类</span>
        <small>{countLabel}</small>
      </div>
      <CatalogSearchField
        label="搜索气运"
        value={query}
        onValueChange={setQuery}
        onSearchIntent={preloadSearch}
        placeholder="搜索名称或效果"
        className="c-fortune-directory__search"
      />
      <FortuneDirectoryList
        data={data}
        selectedCategory={selectedCategory}
        onSelect={setSelectedCategory}
      />
    </aside>
  );
}

export function FortuneDirectoryList({
  data,
  selectedCategory,
  onSelect,
}: {
  data: FortuneSummaryData;
  selectedCategory: FortuneCategorySummary['id'] | 'all';
  onSelect: (value: FortuneCategorySummary['id'] | 'all') => void;
}) {
  const items: Array<{ id: FortuneCategorySummary['id'] | 'all'; label: string; count: number }> = [
    { id: 'all', label: '全部', count: data.stats.fortuneCount },
    ...data.categories,
  ];

  return (
    <nav className="c-fortune-directory__nav" aria-label="气运分类目录">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className="c-fortune-directory__link"
          aria-current={item.id === selectedCategory ? 'true' : undefined}
          onClick={() => onSelect(item.id)}
        >
          <span>{item.label}</span>
          <span className="c-fortune-directory__count">{item.count}</span>
        </button>
      ))}
    </nav>
  );
}
