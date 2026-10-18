'use client';

import { messages } from '../messages';
import { useTranslations } from '@daoyuan/i18n/react';
import type { ReactNode } from 'react';

/** Rankings page frame: the shared reader panel used by the Wiki's card-based pages. */
export function RankingsBoardShell({ children }: { children: ReactNode }) {
  const t = useTranslations(messages);
  return (
    <main className="l-app-shell c-character-detail c-rankings-page" aria-label={t('rankings')}>
      <div className="c-character-detail__stage">
        <div className="c-character-detail__reader-panel c-rankings-board">{children}</div>
      </div>
    </main>
  );
}
