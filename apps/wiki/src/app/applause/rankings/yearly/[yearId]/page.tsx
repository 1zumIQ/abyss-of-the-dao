import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { formatWikiTitle } from '@/modules/catalog/publishing/metadata';
import {
  enumerateYearlyBoardParams,
  isYearlyBoardPeriodId,
  tryResolveYearlyRankingsBoard,
} from '@/modules/catalog/applause/server';
import {
  RankingsBoardList,
  RankingsBoardShell,
  RankingsBoardTabs,
  RankingsBoardUnavailable,
} from '@/modules/catalog/applause/ui';

export const metadata: Metadata = {
  title: formatWikiTitle('年榜'),
  description: '《道渊》人物点赞的历史年榜排行。',
};

// The yearly board is a year-to-date cumulative view while the year is open;
// revalidating at a monthly cadence keeps it fresh without coupling to the
// weekly cron.
export const revalidate = 2592000;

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

  return (
    <RankingsBoardShell>
      <RankingsBoardTabs active="yearly" />
      <h1>年榜 · {yearId}</h1>
      {board ? (
        <RankingsBoardList
          title={`${yearId} 年点赞排行`}
          subtitle={board.periodId === yearId ? '仅展示当年获得点赞的人物' : undefined}
          entries={board.entries}
        />
      ) : (
        <RankingsBoardUnavailable title={`${yearId} 年点赞排行`} />
      )}
    </RankingsBoardShell>
  );
}
