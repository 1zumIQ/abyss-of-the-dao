import type {
  ApplauseBoardPeriodKind,
  ApplauseRankingsBoardEntry,
} from '@/modules/catalog/applause/application';

export type RankingsBoardSection = ApplauseBoardPeriodKind | 'overview';

function tabLabel(section: RankingsBoardSection): string {
  switch (section) {
    case 'overview':
      return '总览';
    case 'weekly':
      return '周榜';
    case 'monthly':
      return '月榜';
    case 'yearly':
      return '年榜';
  }
}

function sectionHref(section: RankingsBoardSection): string {
  return section === 'overview' ? '/applause/rankings' : `/applause/rankings#${section}`;
}

export function RankingsBoardTabs({ active }: { active: RankingsBoardSection }) {
  const sections: RankingsBoardSection[] = ['overview', 'weekly', 'monthly', 'yearly'];
  return (
    <nav className="c-rankings-board__tabs" aria-label="排行榜视图">
      {sections.map((section) => (
        <a
          key={section}
          href={sectionHref(section)}
          aria-current={section === active ? 'page' : undefined}
          className="c-rankings-board__tab"
        >
          {tabLabel(section)}
        </a>
      ))}
    </nav>
  );
}

export function RankingsBoardList({
  title,
  subtitle,
  entries,
}: {
  title: string;
  subtitle?: string;
  entries: ApplauseRankingsBoardEntry[];
}) {
  const ranked = entries.filter(({ count }) => count > 0);
  return (
    <div className="c-rankings-board__panel">
      <div className="c-rankings-board__heading">
        <h2>{title}</h2>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {ranked.length === 0 ? (
        <p className="c-rankings-board__empty">该周期暂无数据</p>
      ) : (
        <ol className="c-rankings-board__list">
          {ranked.map((entry, index) => (
            <li key={entry.characterId} className="c-rankings-board__row">
              <span className="c-rankings-board__rank">{index + 1}</span>
              <span className="c-rankings-board__name">{entry.name}</span>
              <span className="c-rankings-board__count">{entry.count}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function RankingsBoardUnavailable({ title }: { title: string }) {
  return (
    <div className="c-rankings-board__panel">
      <div className="c-rankings-board__heading">
        <h2>{title}</h2>
      </div>
      <p className="c-rankings-board__empty">数据暂不可用，请稍后再试</p>
    </div>
  );
}

export function RankingsBoardShell({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <main className="l-app-shell c-rankings-board" aria-label="点赞排行榜">
      <div className="c-rankings-board__stage">{children}</div>
    </main>
  );
}
