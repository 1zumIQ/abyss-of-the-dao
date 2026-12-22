'use client';

import { useMemo } from 'react';
import {
  useApplauseStore,
  useApplauseWeeklyRanking,
} from '@daoyuan/applause/client/provider';
import type { ApplauseWeeklyRankingSnapshot } from '@daoyuan/applause/client/store-contract';
import type { ApplauseRankedCount, ApplauseReadState } from '@daoyuan/applause/domain';
import {
  resolveApplauseRankBadgeVisual,
  type ApplauseRankBadgeVisual,
} from '@daoyuan/applause/rank-badge';

/** The character's weekly rank while the ranking is current for its week; otherwise only a read state. */
export function currentWeeklyRank(
  { boundaryDeadlineMono, rankings, state, weekId }: ApplauseWeeklyRankingSnapshot,
  characterId: number,
  characterWeekId: string | undefined,
  nowMono: number,
): Readonly<{ rankedCount?: ApplauseRankedCount; state: ApplauseReadState }> {
  const current = boundaryDeadlineMono !== undefined
    && boundaryDeadlineMono > nowMono
    && weekId !== undefined
    && (characterWeekId === undefined || characterWeekId === weekId);
  if (current) return { rankedCount: rankings?.get(characterId), state };
  return { state: state === 'idle' || state === 'loading' ? 'loading' : 'failed' };
}

/**
 * Centralizes weekly-rank resolution so presentation surfaces can choose their
 * own size and placement without inheriting an action control's constraints.
 */
export function useApplauseRankBadgeVisual(
  characterId: number,
  characterWeekId?: string,
): ApplauseRankBadgeVisual {
  const store = useApplauseStore();
  const weeklyRanking = useApplauseWeeklyRanking();

  return useMemo(() => {
    const { rankedCount, state } = currentWeeklyRank(weeklyRanking, characterId, characterWeekId, store.getMonoNow());
    return resolveApplauseRankBadgeVisual(rankedCount, state);
  }, [
    characterId,
    characterWeekId,
    store,
    weeklyRanking,
  ]);
}
