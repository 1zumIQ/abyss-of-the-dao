/* eslint-disable @next/next/no-img-element -- These pre-sized transparent lossless WebPs are tiny UI glyphs served directly from public/. */

import type { ApplauseReadState } from '@/modules/catalog/applause/client/client-store-contract';
import type {
  ApplauseBadgeTier,
  ApplauseRankedCount,
} from '@daoyuan/catalog/applause/domain/ranking';

export type ApplauseRankBadgeVisual =
  | { state: 'ranked'; tier: ApplauseBadgeTier; rank: number }
  | { state: 'unranked' }
  | { state: 'loading' }
  | { state: 'failed' };

/** Pre-sized glyph sets: 64px for pill-scale slots, 128px for hero placements. */
export type ApplauseRankBadgeResolution = '1x' | '2x';

/** Drop-shadow intensity on top of the default soft depth. */
export type ApplauseRankBadgeShadow = 'none' | 'md' | 'lg';

const RANK_LOGO_SIZE: Record<ApplauseRankBadgeResolution, number> = {
  '1x': 64,
  '2x': 128,
};

function rankLogoSrc(tier: ApplauseBadgeTier, resolution: ApplauseRankBadgeResolution): string {
  return resolution === '2x'
    ? `/rank-logos/runtime/2x/${tier}.webp`
    : `/rank-logos/runtime/${tier}.webp`;
}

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

export function applauseRankBadgeLabel(visual: ApplauseRankBadgeVisual): string {
  if (visual.state === 'loading') return '排名加载中';
  if (visual.state === 'failed') return '排名暂不可用';
  if (visual.state === 'unranked') return '未上榜';
  if (visual.tier === 'rank-10') return '前十';
  if (visual.tier === 'rank-100') return '前百';
  if (visual.tier === 'rank-100-plus') return '百名以后';
  return `第 ${visual.rank} 名`;
}

export function ApplauseRankBadge({
  visual,
  compact = false,
  resolution = '1x',
  shadow,
  className = '',
}: {
  visual: ApplauseRankBadgeVisual;
  compact?: boolean;
  resolution?: ApplauseRankBadgeResolution;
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
          src={rankLogoSrc(visual.tier, resolution)}
          width={RANK_LOGO_SIZE[resolution]}
          height={RANK_LOGO_SIZE[resolution]}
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
