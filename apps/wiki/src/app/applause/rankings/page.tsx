import type { Metadata } from 'next';
import { formatWikiTitle } from '@/modules/catalog/publishing/metadata';
import {
  enumerateMonthlyBoardParams,
  enumerateWeeklyBoardParams,
  enumerateYearlyBoardParams,
  tryResolveWeeklyRankingsBoard,
} from '@/modules/catalog/applause/server';
import {
  RankingsBoardList,
  RankingsBoardShell,
  RankingsBoardTabs,
} from '@/modules/catalog/applause/ui';

export const metadata: Metadata = {
  title: formatWikiTitle('点赞排行榜'),
  description: '《道渊》人物点赞的周榜、月榜与年榜历史排行。',
};

export const revalidate = 604800;

export default async function ApplauseRankingsLandingPage() {
  const now = new Date();
  const weeks = enumerateWeeklyBoardParams(now).reverse();
  const months = enumerateMonthlyBoardParams(now).reverse();
  const years = enumerateYearlyBoardParams(now).reverse();
  const currentYear = years[0];
  const latestWeekId = weeks[0];
  const latestWeeklyBoard = latestWeekId
    ? await tryResolveWeeklyRankingsBoard(latestWeekId)
    : undefined;

  return (
    <RankingsBoardShell>
      <RankingsBoardTabs active="overview" />
      <h1>点赞排行榜</h1>
      {latestWeekId && latestWeeklyBoard ? (
        <section aria-labelledby="latest-board-heading">
          <h2 id="latest-board-heading">上周点赞 Top 5</h2>
          <RankingsBoardList
            title={`第 ${latestWeekId} 周`}
            entries={latestWeeklyBoard.entries.slice(0, 5)}
          />
          <p>
            <a href={`/applause/rankings/weekly/${latestWeekId}`}>查看完整周榜</a>
          </p>
        </section>
      ) : null}
      <section id="weekly" aria-labelledby="weekly-board-heading">
        <h2 id="weekly-board-heading">周榜</h2>
        <p>每周一 0 点结算上一周的点赞排行，历史周榜永久保留。</p>
        <ul className="c-rankings-board__index">
          {weeks.map((weekId) => (
            <li key={weekId}>
              <a href={`/applause/rankings/weekly/${weekId}`}>{weekId}</a>
            </li>
          ))}
        </ul>
      </section>
      <section id="monthly" aria-labelledby="monthly-board-heading">
        <h2 id="monthly-board-heading">月榜</h2>
        <p>每月 1 日结算上一个自然月的点赞排行。</p>
        <ul className="c-rankings-board__index">
          {months.map((monthId) => (
            <li key={monthId}>
              <a href={`/applause/rankings/monthly/${monthId}`}>{monthId}</a>
            </li>
          ))}
        </ul>
      </section>
      <section id="yearly" aria-labelledby="yearly-board-heading">
        <h2 id="yearly-board-heading">年榜</h2>
        <p>当前年份按自然年累计，跨年后结算为上一年。</p>
        <ul className="c-rankings-board__index">
          {years.map((yearId) => (
            <li key={yearId}>
              <a href={`/applause/rankings/yearly/${yearId}`}>
                {yearId === currentYear ? `${yearId}（进行中）` : yearId}
              </a>
            </li>
          ))}
        </ul>
      </section>
    </RankingsBoardShell>
  );
}
