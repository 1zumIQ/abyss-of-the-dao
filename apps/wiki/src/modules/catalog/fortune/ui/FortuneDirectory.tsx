'use client';

import { useFortunePage } from './FortunePageProvider';
import type { DatasetFortuneIndex } from '@daoyuan/catalog-data/artifacts';
import type { FortuneCategorySummary } from '@daoyuan/catalog/fortune/domain';
import { CatalogSearchField } from '@/shared/ui';

function FortuneDirectorySkeleton() {
  return (
    <aside className="c-character-detail__portrait-panel c-fortune-directory c-fortune-directory--desktop" aria-busy="true">
      <div className="c-fortune-directory__heading">
        <span>气运分类</span>
        <span className="c-loading-skeleton c-loading-skeleton--badge c-loading-skeleton--badge-short" aria-hidden="true" />
      </div>
      <div className="c-fortune-directory__search" aria-hidden="true">
        <span className="c-loading-skeleton c-loading-skeleton--search" />
      </div>
      <nav className="c-fortune-directory__nav" aria-hidden="true">
        {Array.from({ length: 7 }, (_, index) => (
          <span
            key={index}
            className="c-loading-skeleton c-loading-skeleton--option"
          />
        ))}
      </nav>
    </aside>
  );
}

export function FortuneDirectory() {
  const { data, selectedCategory, setSelectedCategory, query, setQuery } = useFortunePage();

  if (!data) return <FortuneDirectorySkeleton />;

  return (
    <aside className="c-character-detail__portrait-panel c-fortune-directory c-fortune-directory--desktop">
      <div className="c-fortune-directory__heading">
        <span>气运分类</span>
        <small>{data.stats.fortuneCount} 条</small>
      </div>
      <CatalogSearchField
        label="搜索气运"
        value={query}
        onValueChange={setQuery}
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
  data: DatasetFortuneIndex;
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
