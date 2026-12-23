'use client';

import type { ComponentProps, MouseEvent } from 'react';
import { PageLink } from '@daoyuan/ui/page-link';
import { isPlainPrimaryClick } from '@daoyuan/ui/plain-primary-click';
import { useRouteModalActions } from '@/features/modal/navigation/RouteModalCoordinator';
import { resolveRootSlotModalRoute } from '@/features/modal/navigation/source-resolvers';

export function RankingsCharacterLink({
  href,
  onClick,
  ...props
}: ComponentProps<typeof PageLink> & { href: import('next').Route }) {
  const { openRouteModal } = useRouteModalActions();

  return (
    <PageLink
      {...props}
      href={href}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(event);
        if (!isPlainPrimaryClick(event)) return;
        event.preventDefault();
        const backgroundPath = `${window.location.pathname}${window.location.search}` as import('next').Route;
        openRouteModal({
          targetRoute: resolveRootSlotModalRoute(href),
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
