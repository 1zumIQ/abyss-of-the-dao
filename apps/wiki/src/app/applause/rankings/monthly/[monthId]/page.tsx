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

export const metadata: Metadata = {
  title: formatWikiTitle('热度月榜'),
  description: '《道渊》人物点赞热度的历史月榜排行。',
};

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
        title={`月榜 · ${monthId}`}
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
