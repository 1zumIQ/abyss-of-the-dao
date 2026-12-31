'use client';

import type { ComponentProps } from 'react';
import type { Route } from 'next';
import type { RankingsBoardPresentationEntry } from './rankings-presentation';
import { IntentLink } from '@daoyuan/ui/intent-prefetch-link';
import { isPlainPrimaryClick } from '@daoyuan/ui/plain-primary-click';
import { useRouteModalActions } from '@/features/modal/navigation/RouteModalCoordinator';
import { resolveRootSlotModalRoute } from '@/features/modal/navigation/source-resolvers';

export function RankingsCharacterLink({
  entry,
  onClick,
  ...props
}: Omit<ComponentProps<typeof IntentLink>, 'href' | 'onIntent' | 'prefetch'> & { entry: RankingsBoardPresentationEntry }) {
  const { openRouteModal, prefetchRouteModal } = useRouteModalActions();
  const targetRoute = resolveRootSlotModalRoute(entry.href);

  return (
    <IntentLink
      {...props}
      href={entry.href as Route}
      prefetch={false}
      onIntent={() => prefetchRouteModal(targetRoute)}
      onClick={(event) => {
        onClick?.(event);
        if (!isPlainPrimaryClick(event)) return;
        event.preventDefault();
        const backgroundPath = `${window.location.pathname}${window.location.search}` as Route;
        openRouteModal({
          targetRoute,
          targetName: entry.name,
          portrait: entry.portrait,
          trigger: event.currentTarget,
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
