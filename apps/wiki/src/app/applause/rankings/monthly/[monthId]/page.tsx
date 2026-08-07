import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { formatWikiTitle } from '@/modules/catalog/publishing/metadata';
import {
  enumerateMonthlyBoardParams,
  isMonthlyBoardPeriodId,
  tryResolveMonthlyRankingsBoard,
} from '@/modules/catalog/applause/server';
import {
  RankingsBoardList,
  RankingsBoardShell,
  RankingsBoardTabs,
  RankingsBoardUnavailable,
} from '@/modules/catalog/applause/ui';

export const metadata: Metadata = {
  title: formatWikiTitle('月榜'),
  description: '《道渊》人物点赞的历史月榜排行。',
};

// Closed months are immutable; the weekly cron cascades invalidation to this
// layout subtree so the newest closed month regenerates right after the
// boundary, and this window backstops the gap between month changes.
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

  return (
    <RankingsBoardShell>
      <RankingsBoardTabs active="monthly" />
      <h1>月榜 · {monthId}</h1>
      {board ? (
        <RankingsBoardList
          title={`${monthId} 月点赞排行`}
          subtitle="仅展示当月获得点赞的人物"
          entries={board.entries}
        />
      ) : (
        <RankingsBoardUnavailable title={`${monthId} 月点赞排行`} />
      )}
    </RankingsBoardShell>
  );
}
