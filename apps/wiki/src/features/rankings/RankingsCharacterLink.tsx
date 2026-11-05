'use client';

import type { ComponentProps, MouseEvent } from 'react';
import Link from 'next/link';
import { useRouteModalCoordinator } from '@/features/modal/navigation/RouteModalCoordinator';
import { resolveRootSlotModalRoute } from '@/features/modal/navigation/source-resolvers';

export function RankingsCharacterLink({
  href,
  onClick,
  ...props
}: ComponentProps<typeof Link> & { href: import('next').Route }) {
  const { openRouteModal } = useRouteModalCoordinator();

  return (
    <Link
      {...props}
      href={href}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(event);
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        const backgroundPath = `${window.location.pathname}${window.location.search}` as import('next').Route;
        openRouteModal({
          source: 'rankings',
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
