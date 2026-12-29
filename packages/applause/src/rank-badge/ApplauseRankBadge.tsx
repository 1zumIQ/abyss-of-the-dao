import { messages } from './messages';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
/* These pre-sized transparent lossless WebPs are tiny UI glyphs the App serves from public/. */

import type {
  ApplauseReadState,
  ApplauseBadgeTier,
  ApplauseRankedCount,
} from '@daoyuan/applause/domain';

export type ApplauseRankBadgeVisual =
  | { state: 'ranked'; tier: ApplauseBadgeTier; rank: number }
  | { state: 'unranked' }
  | { state: 'loading' }
  | { state: 'failed' };

/** Drop-shadow intensity on top of the default soft depth. */
export type ApplauseRankBadgeShadow = 'none' | 'md' | 'lg';

/** Pre-sized glyph sets by their width. The browser takes the one that suits its screen and page zoom. */
const RANK_LOGO_SETS = [['', 64], ['2x/', 128], ['4x/', 256]] as const;

const rankLogoSrc = (tier: ApplauseBadgeTier, set: typeof RANK_LOGO_SETS[number][0]) => `/rank-logos/runtime/${set}${tier}.webp`;

export function resolveApplauseRankBadgeVisual(
  rankedCount: ApplauseRankedCount | undefined,
  readState: ApplauseReadState,
): ApplauseRankBadgeVisual {
  if (rankedCount) {
    if (rankedCount.count === 0) return { state: 'unranked' };
    if (rankedCount.rank !== undefined && rankedCount.badgeTier !== undefined) {
      return {
        state: 'ranked',
        rank: rankedCount.rank,
        tier: rankedCount.badgeTier,
      };
    }
    return { state: 'failed' };
  }
  return readState === 'idle' || readState === 'loading'
    ? { state: 'loading' }
    : { state: 'failed' };
}

export function applauseRankBadgeLabel(visual: ApplauseRankBadgeVisual, locale: Locale = DEFAULT_LOCALE): string {
  if (visual.state === 'loading') return translate(messages, locale, 'loadingRank');
  if (visual.state === 'failed') return translate(messages, locale, 'rankUnavailable');
  if (visual.state === 'unranked') return translate(messages, locale, 'unranked');
  if (visual.tier === 'rank-10') return translate(messages, locale, 'topTen');
  if (visual.tier === 'rank-100') return translate(messages, locale, 'topHundred');
  if (visual.tier === 'rank-100-plus') return translate(messages, locale, 'beyondTopHundred');
  return translate(messages, locale, 'rankNumber', { p0: visual.rank });
}

export function ApplauseRankBadge({
  visual,
  compact = false,
  size,
  shadow,
  className = '',
}: {
  visual: ApplauseRankBadgeVisual;
  compact?: boolean;
  /** The widest that its picture is shown there, as a CSS length. The stylesheet draws most pictures larger than their slot. */
  size: string;
  shadow?: ApplauseRankBadgeShadow;
  className?: string;
}) {
  return (
    <span
      className={[
        'c-applause-rank-badge',
        compact ? 'c-applause-rank-badge--compact' : '',
        className,
      ].filter(Boolean).join(' ')}
      data-state={visual.state}
      {...(visual.state === 'ranked' ? { 'data-tier': visual.tier } : {})}
      {...(shadow ? { 'data-shadow': shadow } : {})}
      aria-hidden="true"
    >
      {visual.state === 'ranked' ? (
        <img
          className="c-applause-rank-badge__image"
          srcSet={RANK_LOGO_SETS.map(([set, width]) => `${rankLogoSrc(visual.tier, set)} ${width}w`).join(', ')}
          sizes={size}
          src={rankLogoSrc(visual.tier, '')}
          width={64}
          height={64}
          alt=""
          draggable="false"
          decoding="async"
        />
      ) : (
        <span className="c-applause-rank-badge__neutral">
          {visual.state === 'failed' ? '?' : null}
        </span>
      )}
    </span>
  );
}
