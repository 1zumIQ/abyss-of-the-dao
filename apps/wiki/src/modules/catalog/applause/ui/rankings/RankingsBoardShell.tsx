import type { ReactNode } from 'react';

export function RankingsBoardShell({ children }: { children: ReactNode }) {
  return (
    <main className="l-app-shell c-rankings-board" aria-label="人物热度榜">
      <div className="c-rankings-board__stage">{children}</div>
    </main>
  );
}
