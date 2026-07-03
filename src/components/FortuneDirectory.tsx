'use client';

import { Search } from 'lucide-react';
import type { FortuneCategorySummary, FortuneData } from '../domain/fortune';
import { Input } from './ui/input';
import { useFortunePage } from './FortunePageProvider';

type FortuneDirectoryProps = {
  data: FortuneData;
};

export function FortuneDirectory({ data }: FortuneDirectoryProps) {
  const { selectedCategory, setSelectedCategory, query, setQuery } = useFortunePage();

  return (
    <aside className="c-character-detail__portrait-panel c-fortune-directory c-fortune-directory--desktop">
      <div className="c-fortune-directory__heading">
        <span>气运分类</span>
        <small>{data.stats.fortuneCount} 条</small>
      </div>
      <div className="c-fortune-directory__search">
        <Search aria-hidden="true" className="c-fortune-directory__search-icon" />
        <Input
          type="search"
          aria-label="搜索气运"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索名称或效果"
        />
      </div>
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
  data: FortuneData;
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
