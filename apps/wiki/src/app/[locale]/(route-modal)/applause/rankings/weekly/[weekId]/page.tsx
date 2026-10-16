import { messages } from '@/app/composition/route-messages';
import { parseLocale, selectMessage, translate } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { formatWikiTitle } from '@/modules/catalog/publishing/metadata';
import {
  enumerateWeeklyBoardParams,
  isWeeklyBoardPeriodId,
  tryResolveBoardPresentation,
  tryResolveWeeklyRankingsBoard,
} from '@/modules/catalog/applause/server';
import {
  RankingsBoardList,
  RankingsBoardUnavailable,
  RankingsPodium,
} from '@/modules/catalog/applause/ui/rankings';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const locale = parseLocale((await params).locale);
  if (!locale) return {};

  return {
    title: formatWikiTitle(translate(messages, locale, 'weeklyPopularityRankings')),
    description: translate(messages, locale, 'weeklyPopularityHistory'),
  };
}

// Weekly boards are immutable once the week closes; the weekly cron and this
// stale-while-revalidate window keep the latest week fresh at the boundary.
export const dynamic = 'force-static';
export const revalidate = 604800;

export function generateStaticParams() {
  return enumerateWeeklyBoardParams(new Date()).map((weekId) => ({ weekId }));
}

export default async function WeeklyRankingsBoardPage({
  params,
}: {
  params: Promise<{ weekId: string }>;
}) {
  const { weekId } = await params;
  if (!isWeeklyBoardPeriodId(weekId)) notFound();

  const board = await tryResolveWeeklyRankingsBoard(weekId);
  const presentation = board ? await tryResolveBoardPresentation(board) : undefined;

  if (!presentation) {
    return (
      <RankingsBoardUnavailable
        titleId="rankings-weekly-unavailable"
        title={<LocalizedMessage message={selectMessage(messages, 'weeklyRankingsPeriod')} params={{ p0: weekId }} />}
      />
    );
  }
  if (presentation.entries.length === 0) {
    return <p className="c-rankings-board__empty"><LocalizedMessage message={selectMessage(messages, 'noApplauseInPeriod')} /></p>;
  }
  return (
    <>
      <RankingsPodium entries={presentation.entries.slice(0, 3)} />
      <RankingsBoardList entries={presentation.entries.slice(3)} />
    </>
  );
}
