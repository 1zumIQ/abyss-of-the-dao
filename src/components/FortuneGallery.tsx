'use client';

import { useDeferredValue, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { FortuneCategoryId, FortuneData, FortuneRecord } from '../domain/fortune';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Badge } from './ui/badge';

type FortuneGalleryProps = {
  data: FortuneData;
};

export function FortuneGallery({ data }: FortuneGalleryProps) {
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<FortuneCategoryId | 'all'>('all');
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

  function resetFilters() {
    setQuery('');
    setSelectedCategory('all');
  }

  return (
    <div className="c-fortune-gallery">
      <section className="c-fortune-toolbar" aria-label="气运筛选">
        <div className="c-fortune-toolbar__search">
          <Search aria-hidden="true" className="c-fortune-toolbar__search-icon" />
          <Input
            type="search"
            aria-label="搜索气运"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索名称、效果或分类"
          />
        </div>
        <div className="c-fortune-toolbar__meta">
          <Badge variant="secondary">{data.stats.fortuneCount} 条气运</Badge>
          <Badge variant="outline">{filtered.length} / {data.stats.fortuneCount}</Badge>
        </div>
        <div className="c-fortune-toolbar__categories" aria-label="气运分类">
          {data.categories.map((category) => (
            <Button
              key={category.id}
              type="button"
              variant={selectedCategory === category.id ? 'secondary' : 'outline'}
              size="sm"
              onClick={() => setSelectedCategory((current) => (current === category.id ? 'all' : category.id))}
            >
              <span>{category.label}</span>
              <span>{category.count}</span>
            </Button>
          ))}
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>
          <X aria-hidden="true" />
          重置筛选
        </Button>
      </section>

      {groupedFortunes.length > 0 ? (
        <div className="c-fortune-gallery__groups">
          {groupedFortunes.map((group) => (
            <section
              id={`fortune-category-${group.id}`}
              className="c-fortune-group"
              key={group.id}
              aria-labelledby={`fortune-category-title-${group.id}`}
            >
              <div className="c-fortune-group__header">
                <h2 id={`fortune-category-title-${group.id}`}>{group.label}</h2>
                <span>{group.fortunes.length} 条</span>
              </div>
              <div className="c-fortune-card-grid">
                {group.fortunes.map((fortune) => (
                  <FortuneCard key={fortune.id} fortune={fortune} />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="c-empty-state" role="status">
          <h2>没有匹配的气运</h2>
          <p>换一个关键词或清空分类筛选。</p>
        </div>
      )}
    </div>
  );
}

function FortuneCard({ fortune }: { fortune: FortuneRecord }) {
  return (
    <article className="c-fortune-card">
      <div className="c-fortune-card__header">
        <h3>{fortune.name}</h3>
        <Badge variant="outline">#{fortune.id}</Badge>
      </div>
      <p>{fortune.description}</p>
      <div className="c-fortune-card__footer">
        <span>{fortune.categoryLabel}</span>
        <code>{fortune.sourcePool}</code>
      </div>
    </article>
  );
}
