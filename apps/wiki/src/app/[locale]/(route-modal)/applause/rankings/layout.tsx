import type { ReactNode } from 'react';

import { DEFAULT_VERSION_KEY } from '@daoyuan/content/versioning/policy';

import { WikiRouteHeader } from '@/app/composition/WikiRouteHeader';
import { enumerateMonthlyBoardParams, enumerateWeeklyBoardParams, enumerateYearlyBoardParams } from '@/features/rankings/rankings-board';
import { RankingsBoardChrome } from '@/features/rankings/RankingsBoardChrome';
import { RankingsBoardShell } from '@/features/rankings/RankingsBoardShell';

// The weekly cron revalidates this layout subtree at each Beijing week
// boundary; this window backstops the gap so `latest`/`periods` stay fresh.
export const revalidate = 604800;

/**
 * Persistent route header, shell and board chrome for every rankings board.
 * Rendering the hero and period controls here keeps them mounted across
 * period-to-period navigation: only the board body below re-renders (and
 * suspends).
 */
export default function ApplauseRankingsLayout({ children }: { children: ReactNode }) {
  const now = new Date();
  const weeks = enumerateWeeklyBoardParams(now);
  const months = enumerateMonthlyBoardParams(now);
  const years = enumerateYearlyBoardParams(now);

  return (
    <WikiRouteHeader version={DEFAULT_VERSION_KEY} section="rankings">
      <RankingsBoardShell>
        <RankingsBoardChrome
          latest={{
            ...(weeks.length > 0 ? { weekly: weeks[weeks.length - 1] } : {}),
            ...(months.length > 0 ? { monthly: months[months.length - 1] } : {}),
            ...(years.length > 0 ? { yearly: years[years.length - 1] } : {}),
          }}
          periods={{ weekly: weeks, monthly: months, yearly: years }}
        />
        {children}
      </RankingsBoardShell>
    </WikiRouteHeader>
  );
}
