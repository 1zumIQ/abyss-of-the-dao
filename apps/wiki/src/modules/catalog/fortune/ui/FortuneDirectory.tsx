'use client';
import { FORTUNE_CATEGORY_LABEL_KEYS, messages } from './messages';
import { useTranslations } from '@daoyuan/i18n/react';

import { useFortunePage } from './FortunePageProvider';
import type { FortuneCategorySummary } from '@daoyuan/content/fortune/domain';
import type { FortuneSummaryData } from '@/modules/catalog/fortune/contracts';
import { CatalogSearchField } from '@daoyuan/wiki-ui/search/CatalogSearchControls';
import { getCatalogSearchProgress } from '@/modules/catalog/search/client/use-catalog-search';

export function FortuneDirectory() {
  const t = useTranslations(messages);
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
    ? t('loadingSearchData')
    : searchProgress === 'updating'
      ? t('updatingResults')
      : t('entryCount', { p0: data.stats.fortuneCount });

  return (
    <aside id="fortune-directory" className="c-grid-reflow-sidebar c-character-detail__portrait-panel c-fortune-directory c-fortune-directory--desktop c-scroll-region">
      <div className="c-fortune-directory__heading">
        <span>{t('fortuneCategories')}</span>
        <small>{countLabel}</small>
      </div>
      <CatalogSearchField
        label={t('searchFortunes')}
        value={query}
        onValueChange={setQuery}
        onSearchIntent={preloadSearch}
        placeholder={t('searchFortunesPlaceholder')}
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
  const t = useTranslations(messages);
  const items: Array<{ id: FortuneCategorySummary['id'] | 'all'; label: string; count: number }> = [
    { id: 'all', label: t('all'), count: data.stats.fortuneCount },
    ...data.categories.map((category) => ({ ...category, label: t(FORTUNE_CATEGORY_LABEL_KEYS[category.id]) })),
  ];

  return (
    <nav className="c-fortune-directory__nav" aria-label={t('fortuneCategoryDirectory')}>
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
