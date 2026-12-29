'use client';

import { defineMessages } from '@daoyuan/i18n/core';
import { useTranslations } from '@daoyuan/i18n/react';
import { returnToEarlierEntry } from '@daoyuan/ui/return-navigation';
import { Trophy } from 'lucide-react';
import type { Route } from 'next';

import { WikiMainNavigationLink } from './WikiMainNavigationLink';

const messages = defineMessages({
  en: { rankings: 'Rankings', viewRankings: 'View rankings', returnToCharacters: 'Back to characters' },
  zh: { rankings: '排行榜', viewRankings: '查看排行榜', returnToCharacters: '返回人物图鉴' },
});

/**
 * The trophy in the desktop top bar of the gallery and of the rankings board.
 * Rankings are a view of the gallery: off, the trophy opens the board; on, it
 * marks the current page and returns to the gallery. Both stay real routes, so
 * a board keeps its own shareable URL; the on state is `aria-current`, since a
 * link cannot be `aria-pressed`.
 */
export function RankingsToggle<RouteType extends string = string>({
  href,
  current,
}: { href: Route<RouteType>; current: boolean }) {
  const t = useTranslations(messages);
  return (
    <WikiMainNavigationLink<RouteType>
      href={href}
      onClick={current ? returnToEarlierEntry : undefined}
      className="c-topbar__icon c-rankings-toggle"
      aria-label={t('rankings')}
      aria-current={current ? 'page' : undefined}
      title={current ? t('returnToCharacters') : t('viewRankings')}
    >
      <Trophy aria-hidden="true" />
    </WikiMainNavigationLink>
  );
}
