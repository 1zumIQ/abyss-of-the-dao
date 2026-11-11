'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { withLoreSearchQuery } from '@daoyuan/content/lore/routes';
import { Button } from '@daoyuan/ui/button';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@daoyuan/ui/input-group';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import { loreCategoryHref, loreEntryHref, loreIndexHref, type LoreListEntry, type LoreListGroup, type LoreSource } from './lore-source';
import { messages } from './messages';

/** Browse large directories without expanding every category's entries at once. */
export function LoreDirectoryBrowser({ source, groups, currentCategory, currentEntryId, searchQuery }: {
  source: LoreSource;
  groups: readonly LoreListGroup[];
  currentCategory?: string;
  currentEntryId?: LoreListEntry['id'];
  searchQuery: string;
}) {
  const t = useTranslations(messages);
  const [category, setCategory] = useState(currentCategory);
  const [query, setQuery] = useState('');
  const normalized = query.normalize('NFC').trim().toLocaleLowerCase();
  const matches = groups.flatMap((group) => {
    const entries = group.category.toLocaleLowerCase().includes(normalized)
      ? group.entries
      : group.entries.filter((entry) => entry.title.toLocaleLowerCase().includes(normalized));
    return entries.length > 0 ? [{ ...group, entries }] : [];
  });
  const selected = matches.find((group) => group.category === category) ?? matches[0];

  return (
    <div className="c-lore-browser">
      <InputGroup>
        <InputGroupAddon><Search aria-hidden="true" /></InputGroupAddon>
        <InputGroupInput type="search" aria-label={t('findInDirectory')} placeholder={t('findInDirectory')} value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
      </InputGroup>
      <div className="c-lore-browser__panes">
        <nav className="c-lore-browser__categories c-scroll-region" aria-label={t('loreCategories')}>
          <IntentPrefetchLink className="c-lore-browser__category" aria-label={t('loreOverview')} href={withLoreSearchQuery(loreIndexHref(source), searchQuery) as import('next').Route} prefetchMode="full">{t('allLore')}</IntentPrefetchLink>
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
              <IntentPrefetchLink href={withLoreSearchQuery(loreCategoryHref(source, selected.category), searchQuery) as import('next').Route} prefetchMode="full">{t('viewCategory')}</IntentPrefetchLink>
            </Button>
          </div>
          <ol className="c-lore-browser__list">
            {selected.entries.map((entry) => (
              <li key={entry.id}>
                <Link prefetch={false} aria-current={entry.id === currentEntryId ? 'page' : undefined} href={withLoreSearchQuery(loreEntryHref(source, entry), searchQuery) as import('next').Route}>{entry.title}</Link>
              </li>
            ))}
          </ol>
        </nav> : <p role="status" className="c-lore-directory__empty">{t('noMatchingLore')}</p>}
      </div>
    </div>
  );
}
