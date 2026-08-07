import type { Metadata } from 'next';
import { formatWikiTitle } from '@/modules/catalog/publishing/metadata';
import {
  enumerateMonthlyBoardParams,
  enumerateWeeklyBoardParams,
  enumerateYearlyBoardParams,
} from '@/modules/catalog/applause/server';
import {
  RankingsBoardShell,
  RankingsBoardTabs,
} from '@/modules/catalog/applause/ui';

export const metadata: Metadata = {
  title: formatWikiTitle('点赞排行榜'),
  description: '《道渊》人物点赞的周榜、月榜与年榜历史排行。',
};

export const revalidate = 604800;

export default function ApplauseRankingsLandingPage() {
  const now = new Date();
  const weeks = enumerateWeeklyBoardParams(now).reverse();
  const months = enumerateMonthlyBoardParams(now).reverse();
  const years = enumerateYearlyBoardParams(now).reverse();
  const currentYear = years[0];

  return (
    <RankingsBoardShell>
      <RankingsBoardTabs active="overview" />
      <h1>点赞排行榜</h1>
      <section aria-labelledby="weekly-board-heading">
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
      <section aria-labelledby="monthly-board-heading">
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
      <section aria-labelledby="yearly-board-heading">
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

