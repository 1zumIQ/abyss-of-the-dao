'use client';

import { messages } from '../messages';
import { useTranslations } from '@daoyuan/i18n/react';
import type { ReactNode } from 'react';

export function RankingsBoardShell({ children }: { children: ReactNode }) {
  const t = useTranslations(messages);
  return (
    <main className="l-app-shell c-rankings-board" aria-label={t('rankings')}>
      <div className="c-rankings-board__stage">{children}</div>
    </main>
  );
}
