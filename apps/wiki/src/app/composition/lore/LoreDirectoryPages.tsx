'use client';

import { messages } from '@/app/composition/lore/messages';
import { useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import { PillButton } from '@/shared/ui/PillButton';
import type { Route } from 'next';

import { VERSION_LABELS, type VersionKey } from '@daoyuan/catalog/versioning';
import type {
  LoreCategory,
  LoreCategoryGroup,
  LoreIndexEntry,
  LoreRecord,
} from '@daoyuan/catalog/lore/domain';
import { markdownPlainTextSummary } from '@daoyuan/catalog/terms/index';
import {
  loreCategoryPath,
  loreEntryPath,
  withLoreSearchQuery,
} from '@daoyuan/catalog/lore/routes';
import { CatalogResultsState } from '@/shared/ui/CatalogResultsState';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import { LorePageSeparator } from './LorePageSeparator';

type LoreIndexPageProps = {
  version: VersionKey;
  groups: LoreCategoryGroup[];
};

type LoreCategoryPageProps = {
  version: VersionKey;
  category: LoreCategory;
  entries: LoreRecord[];
};

type LoreSearchResultsPageProps = {
  version: VersionKey;
  entries: LoreIndexEntry[];
  totalCount: number;
  query: string;
  state: 'error' | 'ready';
  isUpdating: boolean;
  errorRecoverable: boolean;
  isRetrying: boolean;
  onRetry: () => void;
  onReload: () => void;
};

type LoreEntryCardEntry = Pick<LoreRecord, 'id' | 'category' | 'title' | 'keys'> & Partial<Pick<LoreRecord, 'rawText'>>;

function visibleLoreKeys(keys: readonly string[], noInformation: string): string[] {
  return keys.length > 0 ? [...new Set(keys)] : [noInformation];
}

function LoreEntryCardList({
  version,
  entries,
  label,
  showCategory = false,
  searchQuery = '',
}: {
  version: VersionKey;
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
            <a
              href={withLoreSearchQuery(loreEntryPath(version, entry), searchQuery)}
              className="c-lore-entry-card__title"
            >
              {entry.title}
            </a>
            <span className="c-lore-entry-card__id">
              {showCategory ? `${entry.category} ` : null}
              #{entry.id}
            </span>
          </div>
          <p>{entry.rawText ? markdownPlainTextSummary(entry.rawText) : t('categoryLoreEntry', { p0: entry.category })}</p>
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

export function LoreIndexPage({ version, groups }: LoreIndexPageProps) {
  const t = useTranslations(messages);
  const totalEntries = groups.reduce((sum, group) => sum + group.count, 0);

  return (
    <>
      <div className="c-character-detail__hero">
        <div className="c-character-detail__title-stack">
          <div className="c-character-detail__title-row">
            <h1 id="lore-title">{t('lore')}</h1>
          </div>
          <p className="c-lore-page__intro">{t('loreIntroduction')}</p>
        </div>
        <div className="c-character-detail__meta-badges c-character-detail__hero-badges" aria-label={t('pageProperties')}>
          <Badge variant="secondary">{VERSION_LABELS[version]}</Badge>
          <Badge variant="outline">{t('entryCount', { count: totalEntries })}</Badge>
        </div>
      </div>

      <LorePageSeparator />

      <div className="c-lore-category-grid" aria-label={t('loreCategories')}>
        {groups.map((group) => (
          <article className="c-lore-category-card" key={group.category}>
            <IntentPrefetchLink
              href={loreCategoryPath(version, group.category) as Route}
              className="c-lore-category-card__title"
            >
              {group.category}
            </IntentPrefetchLink>
            <p>{t('entryCount', { count: group.count })}</p>
            <div className="c-lore-category-card__samples" aria-label={t('categoryExamples', { p0: group.category })}>
              {group.entries.slice(0, 5).map((entry) => (
                <a
                  key={entry.id}
                  href={loreEntryPath(version, entry)}
                >
                  {entry.title}
                </a>
              ))}
            </div>
          </article>
        ))}
      </div>
    </>
  );
}

export function LoreCategoryPage({ version, category, entries }: LoreCategoryPageProps) {
  const t = useTranslations(messages);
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
          <Badge variant="secondary">{VERSION_LABELS[version]}</Badge>
          <Badge variant="outline">{t('entryCount', { count: entries.length })}</Badge>
        </div>
      </div>

      <LorePageSeparator />

      <LoreEntryCardList version={version} entries={entries} label={t('categoryEntries', { p0: category })} />
    </>
  );
}

export function LoreSearchResultsPage({
  version,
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
          <Badge variant="secondary">{VERSION_LABELS[version]}</Badge>
          <Badge variant="outline">{resultCountLabel}</Badge>
        </div>
      </div>

      <LorePageSeparator />

      {state === 'error' ? (
        <CatalogResultsState
          className="c-empty-state"
          role="alert"
          ariaLive="polite"
          titleId="lore-search-error-title"
          title={t('fullTextSearchUnavailable')}
          description={errorRecoverable
            ? t('reloadLoreSearch')
            : t('searchPageMismatch')}
          action={(
            <PillButton
              type="button"
              variant="outline"
              size="sm"
              disabled={isRetrying}
              onClick={errorRecoverable ? onRetry : onReload}
            >
              {errorRecoverable
                ? isRetrying ? t('retrying') : t('reload')
                : t('refreshPage')}
            </PillButton>
          )}
        />
      ) : entries.length > 0 ? (
        <LoreEntryCardList
          version={version}
          entries={entries}
          label={t('loreSearchResults')}
          showCategory
          searchQuery={query}
        />
      ) : (
        <CatalogResultsState
          className="c-empty-state"
          role="status"
          titleId="lore-search-empty-title"
          title={t('noMatchingLore')}
          description={t('tryAnotherKeyword')}
        />
      )}
    </>
  );
}
