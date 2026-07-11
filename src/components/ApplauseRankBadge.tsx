/* eslint-disable @next/next/no-img-element -- These pre-sized transparent PNGs are tiny UI glyphs served directly from public/. */

import type { ApplauseReadState } from '../applause/client-store-contract';
import type { ApplauseBadgeTier, ApplauseRankedCount } from '../applause/ranking';

export type ApplauseRankBadgeVisual =
  | { state: 'ranked'; tier: ApplauseBadgeTier; rank: number }
  | { state: 'unranked' }
  | { state: 'loading' }
  | { state: 'failed' };

const RANK_LOGO_SRC: Record<ApplauseBadgeTier, string> = {
  'rank-1': '/rank-logos/runtime/rank-1.png',
  'rank-2': '/rank-logos/runtime/rank-2.png',
  'rank-3': '/rank-logos/runtime/rank-3.png',
  'rank-4': '/rank-logos/runtime/rank-4.png',
  'rank-5': '/rank-logos/runtime/rank-5.png',
  'rank-6': '/rank-logos/runtime/rank-6.png',
  'rank-7': '/rank-logos/runtime/rank-7.png',
  'rank-10': '/rank-logos/runtime/rank-10.png',
  'rank-100': '/rank-logos/runtime/rank-100.png',
  'rank-100-plus': '/rank-logos/runtime/rank-100-plus.png',
};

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
  className = '',
}: {
  visual: ApplauseRankBadgeVisual;
  compact?: boolean;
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
      aria-hidden="true"
    >
      {visual.state === 'ranked' ? (
        <img
          className="c-applause-rank-badge__image"
          src={RANK_LOGO_SRC[visual.tier]}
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
