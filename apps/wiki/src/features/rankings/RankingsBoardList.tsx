'use client';

import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';
import type { Route } from 'next';
import { RankingsCharacterLink } from './RankingsCharacterLink';
import { ChevronRight } from 'lucide-react';
import type { CSSProperties } from 'react';

import { getApplauseBadgeTier } from '@daoyuan/applause/domain';

import type { RankingsBoardPresentationEntry } from '@/features/rankings/rankings-presentation';
import { ApplauseRankBadge } from '@daoyuan/applause/rank-badge';
import { TextAvatar } from '@/shared/character/TextAvatar';
import { useImageComponents } from '@daoyuan/ui/image/components';

const ROW_PORTRAIT_ASPECT_RATIO = 2 / 3;
const ROW_PORTRAIT_SIZES = '2.5rem';
/** Rank-logo glyphs exist for the first seven places; beyond that a serif numeral reads better. */
const RANK_BADGE_LIMIT = 7;

/**
 * Standings from fourth place on. Each row carries a hairline bar scaled to
 * the period leader's count, so the gaps between places read at a glance.
 */
export function RankingsBoardList({
  entries,
  leaderCount = entries[0]?.count ?? 0,
}: {
  entries: RankingsBoardPresentationEntry[];
  /** Applause count of first place; row bars are drawn relative to it. */
  leaderCount?: number;
}) {
  const { ThumbnailImage } = useImageComponents();
  const t = useTranslations(messages);
  if (entries.length === 0) return null;
  return (
    <ol className="c-rankings-board__list">
      {entries.map((entry, index) => (
        <li
          key={entry.characterId}
          className="c-rankings-board__row"
          style={{
            '--stagger-index': index,
            '--rankings-share': leaderCount > 0 ? Math.min(entry.count / leaderCount, 1) : 0,
          } as CSSProperties}
        >
          <RankingsCharacterLink
            href={entry.href as Route}
            prefetch={false}
            className="c-rankings-board__row-link"
          >
            <span className="c-rankings-board__rank" data-rank={entry.rank}>
              {entry.rank <= RANK_BADGE_LIMIT ? (
                <>
                  <ApplauseRankBadge
                    size="2.03125rem"
                    visual={{
                      state: 'ranked',
                      tier: getApplauseBadgeTier(entry.rank),
                      rank: entry.rank,
                    }}
                  />
                  {/* Desktop lists every rank as a plain numeral. */}
                  <span className="c-rankings-board__rank-numeral c-rankings-board__rank-numeral--desktop">{entry.rank}</span>
                </>
              ) : (
                <span className="c-rankings-board__rank-numeral">{entry.rank}</span>
              )}
            </span>
            <span className="c-rankings-board__thumb">
              <ThumbnailImage
                source={entry.portrait}
                sizes={ROW_PORTRAIT_SIZES}
                coverAspectRatio={ROW_PORTRAIT_ASPECT_RATIO}
                alt=""
                fallback={(
                  <TextAvatar alt="" text={entry.name.slice(0, 2)} />
                )}
                loading="lazy"
                decoding="async"
              />
            </span>
            <span className="c-rankings-board__who">
              <span className="c-rankings-board__name">{entry.name}</span>
              {entry.affiliation ? (
                <span className="c-rankings-board__affiliation">{entry.affiliation}</span>
              ) : null}
            </span>
            <span className="c-rankings-board__share" aria-hidden="true" />
            <span className="c-rankings-board__count">
              <strong>{entry.formattedCount}</strong>
              <span className="c-rankings-board__count-unit">{t('applauseUnit')}</span>
            </span>
            <ChevronRight className="c-rankings-board__row-chevron" aria-hidden="true" />
          </RankingsCharacterLink>
        </li>
      ))}
    </ol>
  );
}
