import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { formatWikiTitle } from '@/modules/catalog/publishing/metadata';
import {
  enumerateWeeklyBoardParams,
  isWeeklyBoardPeriodId,
  tryResolveWeeklyRankingsBoard,
} from '@/modules/catalog/applause/server';
import {
  RankingsBoardList,
  RankingsBoardShell,
  RankingsBoardTabs,
  RankingsBoardUnavailable,
} from '@/modules/catalog/applause/ui';

export const metadata: Metadata = {
  title: formatWikiTitle('周榜'),
  description: '《道渊》人物点赞的历史周榜排行。',
};

// Weekly boards are immutable once the week closes; the weekly cron and this
// stale-while-revalidate window keep the latest week fresh at the boundary.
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

  return (
    <RankingsBoardShell>
      <RankingsBoardTabs active="weekly" />
      <h1>周榜 · {weekId}</h1>
      {board ? (
        <RankingsBoardList
          title={`第 ${weekId} 周点赞排行`}
          subtitle="仅展示本周获得点赞的人物"
          entries={board.entries}
        />
      ) : (
        <RankingsBoardUnavailable title={`第 ${weekId} 周点赞排行`} />
      )}
    </RankingsBoardShell>
  );
}
