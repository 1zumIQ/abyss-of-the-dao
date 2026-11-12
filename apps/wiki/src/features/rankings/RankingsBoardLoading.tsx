'use client';

import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';
import { LoadingSkeleton } from '@/shared/shell/LoadingSkeleton';

const PODIUM_RANKS = [1, 2, 3] as const;
const SKELETON_ROW_KEYS = [
  'row-4',
  'row-5',
  'row-6',
  'row-7',
  'row-8',
  'row-9',
  'row-10',
] as const;

/**
 * Board-body skeleton built on the live podium and row classes, so the
 * incoming content lands exactly where the placeholder stood (no reflow).
 * The hero and period toolbar are the page's frame, outside the loading
 * boundary, and never suspend.
 */
export function RankingsBoardLoading() {
  const t = useTranslations(messages);
  return (
    <div className="c-rankings-board__body c-rankings-board__loading" role="status" aria-label={t('loadingRankings')}>
      <div className="c-rankings-board__podium" aria-hidden="true">
        {PODIUM_RANKS.map((rank) => (
          <div key={rank} className="c-rankings-board__podium-item" data-rank={rank}>
            <div className="c-rankings-board__podium-card">
              <span className="c-rankings-board__podium-portrait">
                <LoadingSkeleton className="c-rankings-board__loading-fill" />
              </span>
              <span className="c-rankings-board__podium-body">
                <LoadingSkeleton className="c-rankings-board__loading-line c-rankings-board__loading-line--name" />
                <LoadingSkeleton className="c-rankings-board__loading-line c-rankings-board__loading-line--meta" />
                <LoadingSkeleton className="c-rankings-board__loading-line c-rankings-board__loading-line--count" />
              </span>
            </div>
          </div>
        ))}
      </div>
      <div className="c-rankings-board__standings" aria-hidden="true">
        <div className="c-rankings-board__standings-header">
          <LoadingSkeleton className="c-rankings-board__loading-line c-rankings-board__loading-line--heading" />
        </div>
        <div className="c-rankings-board__list">
          {SKELETON_ROW_KEYS.map((key) => (
            <div key={key} className="c-rankings-board__row">
              <div className="c-rankings-board__row-link">
                <span className="c-rankings-board__rank">
                  <LoadingSkeleton className="c-rankings-board__loading-rank" />
                </span>
                <span className="c-rankings-board__thumb">
                  <LoadingSkeleton className="c-rankings-board__loading-fill" />
                </span>
                <span className="c-rankings-board__who">
                  <LoadingSkeleton className="c-rankings-board__loading-line c-rankings-board__loading-line--name" />
                  <LoadingSkeleton className="c-rankings-board__loading-line c-rankings-board__loading-line--meta" />
                </span>
                <span className="c-rankings-board__share" />
                <span className="c-rankings-board__count">
                  <LoadingSkeleton className="c-rankings-board__loading-line c-rankings-board__loading-line--count" />
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
