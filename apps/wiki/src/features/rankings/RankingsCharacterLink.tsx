'use client';

import type { ComponentProps } from 'react';
import type { Route } from 'next';
import type { RankingsBoardPresentationEntry } from './rankings-presentation';
import { PageLink } from '@daoyuan/ui/page-link';
import { isPlainPrimaryClick } from '@daoyuan/ui/plain-primary-click';
import { useRouteModalActions } from '@/features/modal/navigation/RouteModalCoordinator';
import { resolveRootSlotModalRoute } from '@/features/modal/navigation/source-resolvers';

export function RankingsCharacterLink({
  entry,
  onClick,
  ...props
}: Omit<ComponentProps<typeof PageLink>, 'href' | 'prefetch'> & { entry: RankingsBoardPresentationEntry }) {
  const { openRouteModal } = useRouteModalActions();

  return (
    <PageLink
      {...props}
      href={entry.href as Route}
      prefetch={false}
      onClick={(event) => {
        onClick?.(event);
        if (!isPlainPrimaryClick(event)) return;
        event.preventDefault();
        const backgroundPath = `${window.location.pathname}${window.location.search}` as Route;
        openRouteModal({
          targetRoute: resolveRootSlotModalRoute(entry.href),
          targetName: entry.name,
          portrait: entry.detailPortrait ?? entry.portrait,
          trigger: entry.detailPortrait ? undefined : event.currentTarget,
          backgroundPath,
          context: {
            variant: 'rankings',
            backgroundSearch: undefined,
            closeToPath: backgroundPath,
            closeStrategy: 'history-first',
            characterSequenceEntries: [],
            characterSequenceVersion: undefined,
            shareLanding: undefined,
            resolveRoute: resolveRootSlotModalRoute,
          },
        });
      }}
    />
  );
}
