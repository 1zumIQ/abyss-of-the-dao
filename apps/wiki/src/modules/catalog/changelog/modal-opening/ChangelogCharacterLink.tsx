'use client';

import type { ComponentProps, MouseEvent } from 'react';
import { useRouter } from 'next/navigation';
import { prefetchFullModalRoute, useRouteModalCoordinator } from '@/modules/catalog/modal/client';
import type { WikiPortraitSource } from '@/modules/catalog/character/contracts';
import { IntentPrefetchLink } from '@/shared/ui';
import { resolveChangelogModalRoute } from './changelog-route-resolver';

type ChangelogCharacterLinkProps = Omit<
  ComponentProps<typeof IntentPrefetchLink>,
  'href' | 'as' | 'onNavigate' | 'onIntentPrefetch'
> & {
  href: import('next').Route;
  as: import('next').Route;
  portrait?: WikiPortraitSource;
  label?: string;
};

export function ChangelogCharacterLink({
  href: modalHref,
  as: canonicalHref,
  portrait,
  label,
  scroll = false,
  onClick,
  ...props
}: ChangelogCharacterLinkProps) {
  const router = useRouter();
  const { openRouteModal } = useRouteModalCoordinator();

  return (
    <IntentPrefetchLink
      {...props}
      href={modalHref}
      as={canonicalHref}
      scroll={scroll}
      onIntentPrefetch={() => prefetchFullModalRoute(router, modalHref)}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(event);
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

        event.preventDefault();
        openRouteModal({
          source: 'changelog',
          targetRoute: {
            href: modalHref,
            displayPath: canonicalHref,
          },
          backgroundPath: '/changelog',
          context: {
            variant: 'changelog',
            closeToPath: '/changelog',
            closeStrategy: 'history-first',
            shareLanding: undefined,
            resolveRoute: resolveChangelogModalRoute,
          },
          portrait,
          label,
        });
      }}
    />
  );
}
