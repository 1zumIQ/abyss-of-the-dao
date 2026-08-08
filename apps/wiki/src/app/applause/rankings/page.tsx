import type { Metadata } from 'next';
import type { Route } from 'next';
import { redirect } from 'next/navigation';

import { formatWikiTitle } from '@/modules/catalog/publishing/metadata';
import { enumerateWeeklyBoardParams } from '@/modules/catalog/applause/server';
import { RankingsBoardUnavailable } from '@/modules/catalog/applause/ui/rankings';

export const metadata: Metadata = {
  title: formatWikiTitle('排行榜'),
  description: '《道渊》人物点赞热度的周榜、月榜与年榜历史排行。',
};

export const dynamic = 'force-static';
export const revalidate = 604800;

/** 排行榜没有独立总览:入口默认落到最新周榜,期次切换由榜单页内的周期导航承担。 */
export default function ApplauseRankingsLandingPage() {
  const weeks = enumerateWeeklyBoardParams(new Date());
  const latest = weeks[weeks.length - 1];
  if (latest) redirect(`/applause/rankings/weekly/${latest}` as Route);

  return (
    <RankingsBoardUnavailable
      titleId="rankings-landing-unavailable"
      title="排行榜"
    />
  );
}
