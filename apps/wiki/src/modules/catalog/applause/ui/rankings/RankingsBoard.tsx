'use client';

import { messages } from './messages';
import { useTranslations } from '@daoyuan/i18n/react';
import { Trophy } from 'lucide-react';

import type { RankingsBoardPresentationEntry } from '@/modules/catalog/applause/rankings-presentation';
import { CatalogResultsState } from '@daoyuan/wiki-ui/shell/CatalogResultsState';

import { RankingsBoardList } from './RankingsBoardList';
import { RankingsPodium } from './RankingsPodium';

const PODIUM_SIZE = 3;

/** Board body for one period: podium, then the remaining standings. */
export function RankingsBoard({
  entries,
}: {
  entries: RankingsBoardPresentationEntry[];
}) {
  const t = useTranslations(messages);
  if (entries.length === 0) return <RankingsBoardEmpty />;

  const standings = entries.slice(PODIUM_SIZE);
  return (
    <div className="c-rankings-board__body">
      <RankingsPodium entries={entries.slice(0, PODIUM_SIZE)} />
      {standings.length > 0 ? (
        <section className="c-rankings-board__standings" aria-labelledby="rankings-standings-title">
          <div className="c-rankings-board__standings-header">
            <h2 id="rankings-standings-title">{t('standings')}</h2>
            <span>{t('rankedCharacterCount', { p0: entries.length })}</span>
          </div>
          <RankingsBoardList entries={standings} leaderCount={entries[0].count} />
        </section>
      ) : null}
    </div>
  );
}

function RankingsBoardEmpty() {
  const t = useTranslations(messages);
  return (
    <CatalogResultsState
      as="section"
      className="c-rankings-board__empty c-state-view c-state-view--empty"
      role="status"
      ariaLive="polite"
      titleId="rankings-board-empty"
      title={t('noApplauseYet')}
      description={t('noApplauseDescription')}
      icon={<Trophy />}
    />
  );
}
