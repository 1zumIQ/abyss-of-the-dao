'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { LoreCategory, LoreCategoryGroup } from '@daoyuan/content/lore/domain';
import { loreCategoryPath, loreEntryPath, loreIndexPath, withLoreSearchQuery } from '@daoyuan/content/lore/routes';
import { Button } from '@daoyuan/ui/button';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@daoyuan/ui/input-group';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import { messages } from './messages';

/** Browse large directories without expanding every category's entries at once. */
export function LoreDirectoryBrowser({ version, groups, currentCategory, currentEntryId, searchQuery }: {
  version: VersionKey;
  groups: LoreCategoryGroup[];
  currentCategory?: LoreCategory;
  currentEntryId?: number;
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
          <IntentPrefetchLink className="c-lore-browser__category" aria-label={t('loreOverview')} href={withLoreSearchQuery(loreIndexPath(version), searchQuery) as import('next').Route} prefetchMode="full">{t('allLore')}</IntentPrefetchLink>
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
              <IntentPrefetchLink href={withLoreSearchQuery(loreCategoryPath(version, selected.category), searchQuery) as import('next').Route} prefetchMode="full">{t('viewCategory')}</IntentPrefetchLink>
            </Button>
          </div>
          <ol className="c-lore-browser__list">
            {selected.entries.map((entry) => (
              <li key={entry.id}>
                <Link prefetch={false} aria-current={entry.id === currentEntryId ? 'page' : undefined} href={withLoreSearchQuery(loreEntryPath(version, entry), searchQuery) as import('next').Route}>{entry.title}</Link>
              </li>
            ))}
          </ol>
        </nav> : <p role="status" className="c-lore-directory__empty">{t('noMatchingLore')}</p>}
      </div>
    </div>
  );
}
