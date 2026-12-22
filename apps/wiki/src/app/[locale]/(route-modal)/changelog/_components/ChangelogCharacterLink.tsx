'use client';

import type { ComponentProps, MouseEvent } from 'react';
import { publicWikiRoute } from '@/shared/routing/public-route';
import { useRouteModalActions } from '@/features/modal/navigation/RouteModalCoordinator';
import type { ImageSource } from '@daoyuan/ui/image';
import { IntentLink } from '@daoyuan/ui/intent-prefetch-link';
import { isPlainPrimaryClick } from '@daoyuan/ui/plain-primary-click';
import { decodedImageHandoffFrom } from '@/shared/character/portrait';
import { resolveRootSlotModalRoute } from '@/features/modal/navigation/source-resolvers';

type ChangelogCharacterLinkProps = Omit<
  ComponentProps<typeof IntentLink>,
  'as' | 'href' | 'onIntent' | 'onNavigate' | 'prefetch'
> & {
  href: import('next').Route;
  as: import('next').Route;
  portrait?: ImageSource;
  targetName?: string;
};

export function ChangelogCharacterLink({
  href: modalHref,
  as: canonicalHref,
  portrait,
  targetName,
  scroll = false,
  onClick,
  ...props
}: ChangelogCharacterLinkProps) {
  const { openRouteModal, prefetchRouteModal } = useRouteModalActions();
  const routeTarget = {
    href: modalHref,
    displayPath: canonicalHref,
  };

  return (
    <IntentLink
      {...props}
      href={canonicalHref}
      prefetch={false}
      onIntent={() => prefetchRouteModal(routeTarget)}
      scroll={scroll}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(event);
        if (!isPlainPrimaryClick(event)) return;

        event.preventDefault();
        openRouteModal({
          targetRoute: routeTarget,
          backgroundPath: publicWikiRoute('/changelog'),
          context: {
            variant: 'changelog',
            closeToPath: publicWikiRoute('/changelog'),
            closeStrategy: 'history-first',
            shareLanding: undefined,
            resolveRoute: resolveRootSlotModalRoute,
          },
          openingImage: portrait ? {
            portrait,
            handoff: decodedImageHandoffFrom(
              portrait.url,
              event.currentTarget.querySelector<HTMLImageElement>('img'),
            ),
          } : undefined,
          targetName,
        });
      }}
    />
  );
}
