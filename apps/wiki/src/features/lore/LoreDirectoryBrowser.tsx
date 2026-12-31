'use client';

import { useMemo, useState } from 'react';
import { PageLink } from '@daoyuan/ui/page-link';
import { Search } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { withCatalogSearchQuery } from '@/shared/search/search-query';
import { Button } from '@daoyuan/ui/button';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@daoyuan/ui/input-group';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import { loreCategoryHref, loreEntryHref, loreIndexHref, type LoreListEntry, type LoreListGroup, type LoreSource } from './lore-source';
import { LoreDirectoryNotice } from './LoreDirectoryNotice';
import { messages } from './messages';
import type { WorkshopLoreDirectoryNotice } from './useWorkshopLoreDirectory';

/** Browse large directories without expanding every category's entries at once. */
export function LoreDirectoryBrowser({ source, groups, currentCategory, currentEntryId, searchQuery, notice = null }: {
  source: LoreSource;
  groups: readonly LoreListGroup[];
  currentCategory?: string;
  currentEntryId?: LoreListEntry['id'];
  searchQuery: string;
  /** Why a directory the browser loads has no entries yet. */
  notice?: WorkshopLoreDirectoryNotice | null;
}) {
  const t = useTranslations(messages);
  const [category, setCategory] = useState(currentCategory);
  const [query, setQuery] = useState('');
  const normalized = query.normalize('NFC').trim().toLocaleLowerCase();
  // Lowercased once per directory, not on every keystroke.
  const searchable = useMemo(() => groups.map((group) => ({
    group,
    category: group.category.toLocaleLowerCase(),
    titles: group.entries.map((entry) => entry.title.toLocaleLowerCase()),
  })), [groups]);
  const matches = useMemo(() => {
    // Every category matches an empty query, with all its entries.
    if (normalized === '') return groups.filter((group) => group.entries.length > 0);
    return searchable.flatMap(({ group, category: categoryText, titles }) => {
      const entries = categoryText.includes(normalized)
        ? group.entries
        : group.entries.filter((_entry, index) => titles[index].includes(normalized));
      return entries.length > 0 ? [{ ...group, entries }] : [];
    });
  }, [groups, normalized, searchable]);
  const selected = matches.find((group) => group.category === category) ?? matches[0];

  return (
    <div className="c-lore-browser">
      <InputGroup>
        <InputGroupAddon><Search aria-hidden="true" /></InputGroupAddon>
        <InputGroupInput type="search" aria-label={t('findInDirectory')} placeholder={t('findInDirectory')} value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
      </InputGroup>
      <div className="c-lore-browser__panes">
        <nav className="c-lore-browser__categories c-scroll-region" aria-label={t('loreCategories')}>
          <IntentPrefetchLink className="c-lore-browser__category" aria-label={t('loreOverview')} href={withCatalogSearchQuery(loreIndexHref(source), searchQuery) as import('next').Route} prefetchMode="full">{t('allLore')}</IntentPrefetchLink>
          {matches.map((group) => (
            <button type="button" key={group.category} className="c-lore-browser__category" aria-pressed={group.category === selected?.category} onClick={() => setCategory(group.category)}>
              {group.category}
            </button>
          ))}
        </nav>
        {selected ? <nav className="c-lore-browser__entries c-scroll-region" aria-label={selected.category} key={selected.category}>
          <div className="c-lore-browser__heading">
            <strong>{selected.category}</strong>
            <Button variant="outline" size="sm" asChild>
              <IntentPrefetchLink href={withCatalogSearchQuery(loreCategoryHref(source, selected.category), searchQuery) as import('next').Route} prefetchMode="full">{t('viewCategory')}</IntentPrefetchLink>
            </Button>
          </div>
          <ol className="c-lore-browser__list">
            {selected.entries.map((entry) => (
              <li key={entry.id}>
                <PageLink prefetch={false} aria-current={entry.id === currentEntryId ? 'page' : undefined} href={withCatalogSearchQuery(loreEntryHref(source, entry), searchQuery) as import('next').Route}>{entry.title}</PageLink>
              </li>
            ))}
          </ol>
        </nav> : notice ? <LoreDirectoryNotice notice={notice} /> : <p role="status" className="c-lore-directory__empty">{t('noMatchingLore')}</p>}
      </div>
    </div>
  );
}
