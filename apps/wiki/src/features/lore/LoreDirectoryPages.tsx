'use client';

import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import type { Route } from 'next';

import type { LoreEntryCard } from '@daoyuan/content/lore/domain';
import { withCatalogSearchQuery } from '@/shared/search/search-query';
import { CatalogResultsState } from '@/shared/shell/CatalogResultsState';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import { ReaderSeparator } from '@/shared/shell/ReaderSeparator';
import {
  isWorkshopLoreEntry,
  loreCategoryHref,
  loreEntryHref,
  useLoreSourceLabel,
  workshopLorePackageTitle,
  type LoreListEntry,
  type LoreListGroup,
  type LoreSource,
} from './lore-source';

type LoreIndexPageProps = {
  source: LoreSource;
  groups: readonly LoreListGroup[];
};

type LoreCategoryPageProps = {
  source: LoreSource;
  category: string;
  entries: readonly LoreEntryCardEntry[];
};

type LoreSearchResultsPageProps = {
  source: LoreSource;
  entries: readonly LoreListEntry[];
  totalCount: number;
  query: string;
  state: 'error' | 'ready';
  isUpdating: boolean;
  errorRecoverable: boolean;
  isRetrying: boolean;
  onRetry: () => void;
  onReload: () => void;
};

/** A listed entry, with the summary a category page's card shows of its body. */
type LoreEntryCardEntry = LoreListEntry & Pick<LoreEntryCard, 'summary'>;

function visibleLoreKeys(keys: readonly string[], noInformation: string): string[] {
  return keys.length > 0 ? [...new Set(keys)] : [noInformation];
}

function LoreEntryCardList({
  source,
  entries,
  label,
  showCategory = false,
  searchQuery = '',
}: {
  source: LoreSource;
  entries: readonly LoreEntryCardEntry[];
  label: string;
  showCategory?: boolean;
  searchQuery?: string;
}) {
  const t = useTranslations(messages);
  return (
    <div className="c-lore-entry-list" aria-label={label}>
      {entries.map((entry) => (
        <article className="c-lore-entry-card" key={entry.id}>
          <div className="c-lore-entry-card__header">
            <IntentPrefetchLink
              href={withCatalogSearchQuery(loreEntryHref(source, entry), searchQuery) as Route}
              prefetchMode="full"
              className="c-lore-entry-card__title"
            >
              {entry.title}
            </IntentPrefetchLink>
            {/* A card names its category in search results and a Workshop entry its package; never an entry number. */}
            {showCategory || isWorkshopLoreEntry(entry) ? (
              <span className="c-lore-entry-card__id">
                {[
                  showCategory ? entry.category : null,
                  isWorkshopLoreEntry(entry) ? workshopLorePackageTitle(source, entry) : null,
                ].filter(Boolean).join(' ')}
              </span>
            ) : null}
          </div>
          <p>{entry.summary ?? t('categoryLoreEntry', { p0: entry.category })}</p>
          <div className="c-lore-entry-card__keys" aria-label={t('entryKeywords', { p0: entry.title })}>
            {visibleLoreKeys(entry.keys, t('noInformation')).map((key) => (
              <span key={key}>{key}</span>
            ))}
          </div>
        </article>
      ))}
    </div>
  );
}

export function LoreIndexPage({ source, groups }: LoreIndexPageProps) {
  const t = useTranslations(messages);
  const sourceLabel = useLoreSourceLabel(source);
  const totalEntries = groups.reduce((sum, group) => sum + group.count, 0);

  return (
    <>
      <div className="c-character-detail__hero">
        <div className="c-character-detail__title-stack">
          <div className="c-character-detail__title-row">
            <h1 id="lore-title">{t('lore')}</h1>
          </div>
          <p className="c-lore-page__intro">{t(source.kind === 'builtin' ? 'loreIntroduction' : 'workshopLoreIntroduction')}</p>
        </div>
        <div className="c-character-detail__meta-badges c-character-detail__hero-badges" aria-label={t('pageProperties')}>
          <Badge variant="secondary">{sourceLabel}</Badge>
          <Badge variant="outline">{t('entryCount', { count: totalEntries })}</Badge>
        </div>
      </div>

      <ReaderSeparator />

      {groups.length > 0 ? <div className="c-lore-category-grid" aria-label={t('loreCategories')}>
        {groups.map((group) => (
          <article className="c-lore-category-card" key={group.category}>
            <IntentPrefetchLink
              href={loreCategoryHref(source, group.category) as Route}
              prefetchMode="full"
              className="c-lore-category-card__title"
            >
              {group.category}
            </IntentPrefetchLink>
            <p>{t('entryCount', { count: group.count })}</p>
            <div className="c-lore-category-card__samples" aria-label={t('categoryExamples', { p0: group.category })}>
              {group.entries.slice(0, 5).map((entry) => (
                <IntentPrefetchLink
                  key={entry.id}
                  href={loreEntryHref(source, entry) as Route}
                  prefetchMode="full"
                >
                  {entry.title}
                </IntentPrefetchLink>
              ))}
            </div>
          </article>
        ))}
      </div> : (
        // Only the Workshop list can be empty: every builtin version has Lore.
        <CatalogResultsState
          role="status"
          titleId="lore-empty-title"
          title={t('noWorkshopLore')}
          description={t('workshopLoreEmpty')}
        />
      )}
    </>
  );
}

export function LoreCategoryPage({ source, category, entries }: LoreCategoryPageProps) {
  const t = useTranslations(messages);
  const sourceLabel = useLoreSourceLabel(source);
  return (
    <>
      <div className="c-character-detail__hero">
        <div className="c-character-detail__title-stack">
          <div className="c-character-detail__title-row">
            <h1 id="lore-category-title">{category}</h1>
          </div>
          <p>{t('categoryIntroduction')}</p>
        </div>
        <div className="c-character-detail__meta-badges c-character-detail__hero-badges" aria-label={t('categoryProperties')}>
          <Badge variant="secondary">{sourceLabel}</Badge>
          <Badge variant="outline">{t('entryCount', { count: entries.length })}</Badge>
        </div>
      </div>

      <ReaderSeparator />

      <LoreEntryCardList source={source} entries={entries} label={t('categoryEntries', { p0: category })} />
    </>
  );
}

export function LoreSearchResultsPage({
  source,
  entries,
  totalCount,
  query,
  state,
  isUpdating,
  errorRecoverable,
  isRetrying,
  onRetry,
  onReload,
}: LoreSearchResultsPageProps) {
  const t = useTranslations(messages);
  const sourceLabel = useLoreSourceLabel(source);
  const trimmedQuery = query.trim();
  const resultCountLabel = state === 'error'
    ? t('searchUnavailable')
    : isUpdating
      ? t('updatingEntryResults', { p0: entries.length, p1: totalCount })
      : t('loreResultsCount', { p0: entries.length, p1: totalCount });

  return (
    <>
      <div className="c-character-detail__hero">
        <div className="c-character-detail__title-stack">
          <div className="c-character-detail__title-row">
            <h1 id="lore-search-title">{t('searchResults')}</h1>
          </div>
          {trimmedQuery ? <p>{t('queryResultsDescription', { query: trimmedQuery })}</p> : null}
        </div>
        <div className="c-character-detail__meta-badges c-character-detail__hero-badges" aria-label={t('searchProperties')}>
          <Badge variant="secondary">{sourceLabel}</Badge>
          <Badge variant="outline">{resultCountLabel}</Badge>
        </div>
      </div>

      <ReaderSeparator />

      {state === 'error' ? (
        <CatalogResultsState
          role="alert"
          ariaLive="polite"
          titleId="lore-search-error-title"
          title={t('fullTextSearchUnavailable')}
          description={errorRecoverable
            ? t('reloadLoreSearch')
            : t('searchPageMismatch')}
          action={(
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isRetrying}
              onClick={errorRecoverable ? onRetry : onReload}
            >
              {errorRecoverable
                ? isRetrying ? t('retrying') : t('reload')
                : t('refreshPage')}
            </Button>
          )}
        />
      ) : entries.length > 0 ? (
        <LoreEntryCardList
          source={source}
          entries={entries}
          label={t('loreSearchResults')}
          showCategory
          searchQuery={query}
        />
      ) : (
        <CatalogResultsState
          role="status"
          titleId="lore-search-empty-title"
          title={t('noMatchingLore')}
          description={t('tryAnotherKeyword')}
        />
      )}
    </>
  );
}
