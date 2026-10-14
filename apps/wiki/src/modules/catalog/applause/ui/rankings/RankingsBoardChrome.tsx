'use client';
import { messages } from '../messages';
import { useTranslations } from '@daoyuan/i18n/react';

import type { Route } from 'next';
import { useSelectedLayoutSegments } from 'next/navigation';

import type {
  ApplauseBoardPeriodArchive,
  ApplauseBoardPeriodKind,
} from '@/modules/catalog/applause/application';

import { RankingsBoardMasthead } from './RankingsBoardMasthead';
import { RankingsMobileChrome } from './RankingsMobileChrome';
import type { RankingsPeriodLatest } from './RankingsPeriodNav';

const KIND_LABELS: Record<ApplauseBoardPeriodKind, keyof typeof messages.en> = {
  weekly: 'weeklyRankings',
  monthly: 'monthlyRankings',
  yearly: 'yearlyRankings',
};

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
  const t = useTranslations(messages);
  const segments = useSelectedLayoutSegments();
  const kind = isBoardPeriodKind(segments[0]) ? segments[0] : undefined;
  const periodId = kind && typeof segments[1] === 'string' ? segments[1] : undefined;

  const ids = kind ? periods[kind] : [];
  const index = periodId ? ids.indexOf(periodId) : -1;
  const previousPeriodId = index > 0 ? ids[index - 1] : undefined;
  const nextPeriodId = index >= 0 && index < ids.length - 1 ? ids[index + 1] : undefined;

  return (
    <>
      <RankingsMobileChrome latest={latest} />
      <RankingsBoardMasthead
        subtitle={kind && periodId
          ? `${t(KIND_LABELS[kind])} · ${periodId}`
          : t('historicalPopularity')}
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
