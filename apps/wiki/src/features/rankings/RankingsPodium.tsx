'use client';

import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';
import type { Route } from 'next';
import { RankingsCharacterLink } from './RankingsCharacterLink';

import { getApplauseBadgeTier } from '@daoyuan/applause/domain';

import type { RankingsBoardPresentationEntry } from '@/features/rankings/rankings-presentation';
import { ApplauseRankBadge } from '@daoyuan/applause/rank-badge';
import { TextAvatar } from '@/shared/character/TextAvatar';
import { useImageComponents } from '@daoyuan/ui/image/components';

const PODIUM_PORTRAIT_ASPECT_RATIO = 2 / 3;
const FIRST_PORTRAIT_SIZES = '(max-width: 45rem) 36vw, 15rem';
const PODIUM_PORTRAIT_SIZES = '(max-width: 45rem) 28vw, 12rem';
/** Only phones show the medals. */
const [FIRST_BADGE_SIZE, PODIUM_BADGE_SIZE] = ['3.3125rem', '2.46875rem'];

/**
 * Top-three stage: DOM order stays 1-2-3 for reading and assistive tech; CSS
 * seats #1 in the center, raised above #2 and #3 at every width.
 */
export function RankingsPodium({
  entries,
}: {
  entries: RankingsBoardPresentationEntry[];
}) {
  const { ThumbnailImage } = useImageComponents();
  const t = useTranslations(messages);
  if (entries.length === 0) return null;
  return (
    <ol className="c-rankings-board__podium" aria-label={t('topThreeThisPeriod')}>
      {entries.map((entry) => (
        <li
          key={entry.characterId}
          className="c-rankings-board__podium-item"
          data-rank={entry.rank}
        >
          <RankingsCharacterLink
            href={entry.href as Route}
            prefetch={false}
            className="c-rankings-board__podium-card"
          >
            <span className="c-rankings-board__podium-portrait">
              <ThumbnailImage
                source={entry.portrait}
                sizes={entry.rank === 1 ? FIRST_PORTRAIT_SIZES : PODIUM_PORTRAIT_SIZES}
                coverAspectRatio={PODIUM_PORTRAIT_ASPECT_RATIO}
                alt={entry.name}
                fallback={(
                  <TextAvatar alt={entry.name} text={entry.name.slice(0, 2)} />
                )}
                loading="eager"
                decoding="async"
              />
            </span>
            <ApplauseRankBadge
              className="c-rankings-board__podium-badge"
              size={entry.rank === 1 ? FIRST_BADGE_SIZE : PODIUM_BADGE_SIZE}
              shadow="lg"
              visual={{
                state: 'ranked',
                tier: getApplauseBadgeTier(entry.rank),
                rank: entry.rank,
              }}
            />
            {/* Desktop draws the rank as a flat numbered badge in the medal's place. */}
            <span className="c-rankings-board__podium-badge c-rankings-board__podium-rank" aria-hidden="true">
              {entry.rank}
            </span>
            <span className="c-rankings-board__podium-body">
              <span className="c-rankings-board__podium-name">{entry.name}</span>
              {entry.affiliation ? (
                <span className="c-rankings-board__podium-affiliation">
                  {entry.affiliation}
                </span>
              ) : null}
              <span className="c-rankings-board__podium-count">
                <strong>{entry.formattedCount}</strong>
                <span className="c-rankings-board__count-unit">{t('applauseUnit')}</span>
              </span>
            </span>
          </RankingsCharacterLink>
        </li>
      ))}
    </ol>
  );
}
