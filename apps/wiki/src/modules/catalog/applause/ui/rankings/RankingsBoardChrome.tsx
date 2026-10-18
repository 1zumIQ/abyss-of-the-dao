'use client';

import type { Route } from 'next';
import { useSelectedLayoutSegments } from 'next/navigation';

import type {
  ApplauseBoardPeriodArchive,
  ApplauseBoardPeriodKind,
} from '@/modules/catalog/applause/application';

import { RankingsBoardMasthead } from './RankingsBoardMasthead';
import { RankingsMobileChrome } from './RankingsMobileChrome';
import { RankingsPeriodNav, type RankingsPeriodLatest } from './RankingsPeriodNav';

function isBoardPeriodKind(segment: string | undefined): segment is ApplauseBoardPeriodKind {
  return segment === 'weekly' || segment === 'monthly' || segment === 'yearly';
}

/**
 * Persistent rankings chrome rendered by the rankings layout. The active kind,
 * current period and its chronological siblings derive from the client-side
 * route segments, so period-to-period navigation re-renders only the board
 * body below — this chrome never suspends and never shows a skeleton.
 */
export function RankingsBoardChrome({
  latest,
  periods,
}: {
  latest: RankingsPeriodLatest;
  periods: ApplauseBoardPeriodArchive;
}) {
  const segments = useSelectedLayoutSegments();
  const kind = isBoardPeriodKind(segments[0]) ? segments[0] : undefined;
  const periodId = kind && typeof segments[1] === 'string' ? segments[1] : undefined;

  const ids = kind ? periods[kind] : [];
  const index = periodId ? ids.indexOf(periodId) : -1;
  const previousPeriodId = index > 0 ? ids[index - 1] : undefined;
  const nextPeriodId = index >= 0 && index < ids.length - 1 ? ids[index + 1] : undefined;
  // Only the newest yearly board is still open; every other period is closed.
  const openYearId = periods.yearly[periods.yearly.length - 1];
  const status = kind && periodId
    ? kind === 'yearly' && periodId === openYearId ? 'inProgress' : 'final'
    : undefined;

  return (
    <>
      <RankingsMobileChrome latest={latest} />
      <RankingsBoardMasthead status={status} />
      <RankingsPeriodNav
        active={kind ?? 'weekly'}
        latest={latest}
        periods={periods}
        currentPeriodId={periodId}
        previousHref={kind && previousPeriodId
          ? `/applause/rankings/${kind}/${previousPeriodId}` as Route
          : undefined}
        nextHref={kind && nextPeriodId
          ? `/applause/rankings/${kind}/${nextPeriodId}` as Route
          : undefined}
      />
    </>
  );
}
