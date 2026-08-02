'use client';

import { useMemo } from 'react';
import {
  useApplauseStore,
  useApplauseWeeklyRanking,
} from '@/modules/catalog/applause/client/ApplauseProvider';
import {
  resolveApplauseRankBadgeVisual,
  type ApplauseRankBadgeVisual,
} from './ApplauseRankBadge';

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
    const nowMono = store.getMonoNow();
    const hasCurrentWeeklyRanking = weeklyRanking.boundaryDeadlineMono !== undefined
      && weeklyRanking.boundaryDeadlineMono > nowMono
      && weeklyRanking.weekId !== undefined
      && (characterWeekId === undefined || characterWeekId === weeklyRanking.weekId);

    return resolveApplauseRankBadgeVisual(
      hasCurrentWeeklyRanking ? weeklyRanking.rankings?.get(characterId) : undefined,
      hasCurrentWeeklyRanking
        ? weeklyRanking.state
        : weeklyRanking.state === 'idle' || weeklyRanking.state === 'loading'
          ? 'loading'
          : 'failed',
    );
  }, [
    characterId,
    characterWeekId,
    store,
    weeklyRanking.boundaryDeadlineMono,
    weeklyRanking.rankings,
    weeklyRanking.state,
    weeklyRanking.weekId,
  ]);
}
