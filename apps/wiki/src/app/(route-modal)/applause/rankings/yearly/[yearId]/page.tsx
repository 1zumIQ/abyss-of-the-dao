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

export const metadata: Metadata = {
  title: formatWikiTitle('热度年榜'),
  description: '《道渊》人物点赞热度的历史年榜排行。',
};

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
        title={`年榜 · ${yearId}`}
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
