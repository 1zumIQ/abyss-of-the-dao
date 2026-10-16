import { messages } from '@/app/composition/route-messages';
import { parseLocale, selectMessage, translate } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { formatWikiTitle } from '@/modules/catalog/publishing/metadata';
import {
  enumerateYearlyBoardParams,
  isYearlyBoardPeriodId,
  tryResolveBoardPresentation,
  tryResolveYearlyRankingsBoard,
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
    title: formatWikiTitle(translate(messages, locale, 'yearlyPopularityRankings')),
    description: translate(messages, locale, 'yearlyPopularityHistory'),
  };
}

// The yearly board is a year-to-date cumulative view while the year is open.
// The weekly cron revalidates this layout subtree, so the open year regenerates
// on the next visit after each Beijing week boundary; this window backstops
// the gap when the cron is unavailable.
export const dynamic = 'force-static';
export const revalidate = 604800;

export function generateStaticParams() {
  return enumerateYearlyBoardParams(new Date()).map((yearId) => ({ yearId }));
}

export default async function YearlyRankingsBoardPage({
  params,
}: {
  params: Promise<{ yearId: string }>;
}) {
  const { yearId } = await params;
  if (!isYearlyBoardPeriodId(yearId)) notFound();

  const board = await tryResolveYearlyRankingsBoard(yearId);
  const presentation = board ? await tryResolveBoardPresentation(board) : undefined;

  if (!presentation) {
    return (
      <RankingsBoardUnavailable
        titleId="rankings-yearly-unavailable"
        title={<LocalizedMessage message={selectMessage(messages, 'yearlyRankingsPeriod')} params={{ p0: yearId }} />}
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
