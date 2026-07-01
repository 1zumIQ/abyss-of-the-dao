'use client';

import Link from 'next/link';
import type { ComponentProps } from 'react';
import { useRouteModalCoordinator } from './RouteModalCoordinator';
import type { ModalImageSize } from './modalMedia';

type ChangelogCharacterLinkProps = Omit<ComponentProps<typeof Link>, 'href' | 'as' | 'onNavigate' | 'prefetch'> & {
  href: import('next').Route;
  as: import('next').Route;
  imageThumb?: string;
  imageThumbSize?: ModalImageSize;
  label?: string;
};

export function ChangelogCharacterLink({
  href: modalHref,
  as: canonicalHref,
  imageThumb,
  imageThumbSize,
  label,
  scroll = false,
  ...props
}: ChangelogCharacterLinkProps) {
  const { openRouteModal } = useRouteModalCoordinator();

  return (
    <Link
      {...props}
      href={modalHref}
      as={canonicalHref}
      scroll={scroll}
      onNavigate={(event) => {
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
            shareLanding: undefined,
          },
          imageThumb,
          imageSize: imageThumbSize,
          label,
        });
      }}
    />
  );
}
