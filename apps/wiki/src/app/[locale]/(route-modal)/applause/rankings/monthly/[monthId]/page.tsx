import { messages } from '@/app/composition/route-messages';
import { parseLocale, selectMessage, translate } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { formatWikiTitle } from '@/modules/catalog/publishing/metadata';
import {
  enumerateMonthlyBoardParams,
  isMonthlyBoardPeriodId,
  tryResolveBoardPresentation,
  tryResolveMonthlyRankingsBoard,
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
    title: formatWikiTitle(translate(messages, locale, 'monthlyPopularityRankings')),
    description: translate(messages, locale, 'monthlyPopularityHistory'),
  };
}

// Closed months are immutable; the weekly cron cascades invalidation to this
// layout subtree so the newest closed month regenerates right after the
// boundary, and this window backstops the gap between month changes.
export const dynamic = 'force-static';
export const revalidate = 604800;

export function generateStaticParams() {
  return enumerateMonthlyBoardParams(new Date()).map((monthId) => ({ monthId }));
}

export default async function MonthlyRankingsBoardPage({
  params,
}: {
  params: Promise<{ monthId: string }>;
}) {
  const { monthId } = await params;
  if (!isMonthlyBoardPeriodId(monthId)) notFound();

  const board = await tryResolveMonthlyRankingsBoard(monthId);
  const presentation = board ? await tryResolveBoardPresentation(board) : undefined;

  if (!presentation) {
    return (
      <RankingsBoardUnavailable
        titleId="rankings-monthly-unavailable"
        title={<LocalizedMessage message={selectMessage(messages, 'monthlyRankingsPeriod')} params={{ p0: monthId }} />}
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
