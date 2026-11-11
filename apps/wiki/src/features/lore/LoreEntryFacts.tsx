'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { SearchHighlightedText } from '@/shared/search/SearchHighlight';
import { WorkshopProvenanceFacts } from '@/shared/workshop/WorkshopProvenanceFacts';
import { WorkshopSummaryFact } from '@/shared/workshop/WorkshopSummaryFact';

import { loreEntryView, type LoreEntrySource } from './lore-source';
import { messages } from './messages';

/**
 * A Lore entry's facts grid: a builtin entry's number, then its keys, then a
 * Workshop entry's summary and provenance.
 */
export function LoreEntryFacts({
  source,
  className,
  openLinksInNewTab,
}: {
  source: LoreEntrySource;
  className: string;
  openLinksInNewTab?: boolean;
}) {
  const t = useTranslations(messages);
  const { keys } = loreEntryView(source);
  return (
    <dl className={className}>
      {source.kind === 'builtin' ? (
        <div>
          <dt>{t('entryId')}</dt>
          <dd>#{source.entry.id}</dd>
        </div>
      ) : null}
      <div className="c-info-grid__alias">
        <dt>{t('keywords')}</dt>
        <dd>
          <SearchHighlightedText text={keys.length ? keys.join('、') : t('noInformation')} />
        </dd>
      </div>
      {source.kind === 'workshop' ? (
        <>
          <WorkshopSummaryFact summary={source.workshop.document.summary} />
          <WorkshopProvenanceFacts entry={source.workshop} openInNewTab={openLinksInNewTab} />
        </>
      ) : null}
    </dl>
  );
}
