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

export const metadata: Metadata = {
  title: formatWikiTitle('热度周榜'),
  description: '《道渊》人物点赞热度的历史周榜排行。',
};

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
        title={`周榜 · ${weekId}`}
      />
    );
  }
  if (presentation.entries.length === 0) {
    return <p className="c-rankings-board__empty">该周期暂无点赞数据</p>;
  }
  return (
    <>
      <RankingsPodium entries={presentation.entries.slice(0, 3)} />
      <RankingsBoardList entries={presentation.entries.slice(3)} />
    </>
  );
}
