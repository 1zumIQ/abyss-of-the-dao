'use client';

import { messages } from '../messages';
import { useTranslations } from '@daoyuan/i18n/react';
import { LoadingSkeleton } from '@/shared/ui/LoadingSkeleton';

const SKELETON_ROW_KEYS = [
  'row-4',
  'row-5',
  'row-6',
  'row-7',
  'row-8',
  'row-9',
  'row-10',
] as const;

function PodiumItemSkeleton({ first = false }: { first?: boolean }) {
  return (
    <div
      className={[
        'c-rankings-board__loading-podium-item',
        first ? 'c-rankings-board__loading-podium-item--first' : '',
      ].filter(Boolean).join(' ')}
    >
      <LoadingSkeleton className="c-rankings-board__loading-badge" />
      <LoadingSkeleton className="c-rankings-board__loading-portrait" />
      <LoadingSkeleton className="c-rankings-board__loading-name" />
      <LoadingSkeleton className="c-rankings-board__loading-meta" />
      <LoadingSkeleton className="c-rankings-board__loading-count" />
    </div>
  );
}

/**
 * Skeleton mirroring the real podium/row geometry one-to-one, so the incoming
 * content lands exactly where the placeholder stood (no reflow). Only the
 * board body is covered: the masthead and period navigation live in the
 * persistent rankings layout and never suspend.
 */
export function RankingsBoardLoading() {
  const t = useTranslations(messages);
  return (
    <div className="c-rankings-board__loading" role="status" aria-label={t('loadingRankings')}>
      <div className="c-rankings-board__loading-podium">
        <PodiumItemSkeleton />
        <PodiumItemSkeleton first />
        <PodiumItemSkeleton />
      </div>
      <div className="c-rankings-board__loading-rows">
        {SKELETON_ROW_KEYS.map((key) => (
          <div key={key} className="c-rankings-board__loading-row">
            <LoadingSkeleton className="c-rankings-board__loading-row-rank" />
            <LoadingSkeleton className="c-rankings-board__loading-row-thumb" />
            <div className="c-rankings-board__loading-row-who">
              <LoadingSkeleton className="c-rankings-board__loading-row-name" />
              <LoadingSkeleton className="c-rankings-board__loading-row-affiliation" />
            </div>
            <LoadingSkeleton className="c-rankings-board__loading-row-count" />
          </div>
        ))}
      </div>
    </div>
  );
}
