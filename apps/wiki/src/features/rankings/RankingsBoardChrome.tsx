'use client';

import type { ApplauseBoardPeriodArchive, ApplauseBoardPeriodKind } from '@/features/rankings/rankings-presentation';
import { rankingsBoardPath } from '@/features/rankings/rankings-presentation';

import { RankingsBoardMasthead } from "./RankingsBoardMasthead";
import { RankingsMobileChrome } from "./RankingsMobileChrome";
import { RankingsPeriodNav } from "./RankingsPeriodNav";

/**
 * The rankings chrome, rendered by every rankings page around its board. The
 * page names the board it shows, so the active kind, the current period and
 * its chronological siblings stay the page's while a modal opened over the
 * board changes the URL. The chrome never suspends and never shows a skeleton.
 */
export function RankingsBoardChrome({
  period,
  periods,
}: {
  /** The board the page shows; none on the landing page. */
  period?: Readonly<{ kind: ApplauseBoardPeriodKind; periodId: string }>;
  periods: ApplauseBoardPeriodArchive;
}) {
  const kind = period?.kind;
  const periodId = period?.periodId;

  const ids = kind ? periods[kind] : [];
  const index = periodId ? ids.indexOf(periodId) : -1;
  const previousPeriodId = index > 0 ? ids[index - 1] : undefined;
  const nextPeriodId = index >= 0 && index < ids.length - 1 ? ids[index + 1] : undefined;
  // Only the newest yearly board is still open; every other period is closed.
  const openYearId = periods.yearly.at(-1);
  const status = kind && periodId
    ? kind === 'yearly' && periodId === openYearId ? 'inProgress' : 'final'
    : undefined;

  return (
    <>
      <RankingsMobileChrome periods={periods} />
      <RankingsBoardMasthead status={status} />
      <RankingsPeriodNav
        active={kind ?? 'weekly'}
        periods={periods}
        currentPeriodId={periodId}
        previousHref={kind && previousPeriodId
          ? rankingsBoardPath(kind, previousPeriodId)
          : undefined}
        nextHref={kind && nextPeriodId
          ? rankingsBoardPath(kind, nextPeriodId)
          : undefined}
      />
    </>
  );
}
