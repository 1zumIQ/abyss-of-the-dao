'use client';

import type { ComponentProps, MouseEvent } from 'react';
import { publicWikiRoute } from '@daoyuan/wiki-ui/routing/public-route';
import { useRouteModalCoordinator } from '@daoyuan/catalog-modal/client';
import type { WikiPortraitSource } from '@daoyuan/catalog-data/domain/character';
import { IntentLink } from '@daoyuan/ui/intent-prefetch-link';
import { decodedImageHandoffFrom } from '@daoyuan/catalog-data/domain/character';
import { resolveRootSlotModalRoute } from '@daoyuan/catalog-modal/routes';

type ChangelogCharacterLinkProps = Omit<
  ComponentProps<typeof IntentLink>,
  'as' | 'href' | 'onIntent' | 'onNavigate' | 'prefetch'
> & {
  href: import('next').Route;
  as: import('next').Route;
  portrait?: WikiPortraitSource;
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
  const { openRouteModal, prefetchRouteModal } = useRouteModalCoordinator();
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
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

        event.preventDefault();
        openRouteModal({
          source: 'changelog',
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
