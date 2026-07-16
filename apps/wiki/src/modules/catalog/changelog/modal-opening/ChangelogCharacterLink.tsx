'use client';

import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useRef,
  type ComponentProps,
  type FocusEvent,
  type MouseEvent,
  type TouchEvent,
} from 'react';
import { useRouter } from 'next/navigation';
import {
  prefetchFullModalRoute,
  prefetchModalThumbnail,
  useRouteModalCoordinator,
} from '@/modules/catalog/modal/client';
import type { ModalImageSize } from '@/modules/catalog/modal/contracts';
import { resolveChangelogModalRoute } from './changelog-route-resolver';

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
  onFocus,
  onMouseEnter,
  onTouchStart,
  onClick,
  ...props
}: ChangelogCharacterLinkProps) {
  const { openRouteModal } = useRouteModalCoordinator();
  const router = useRouter();
  const linkRef = useRef<HTMLAnchorElement | null>(null);
  const prefetchedRef = useRef(false);

  useEffect(() => {
    prefetchedRef.current = false;
  }, [imageThumb, modalHref]);

  const prefetchRoute = useCallback(() => {
    if (prefetchedRef.current) return;
    prefetchedRef.current = true;
    prefetchModalThumbnail(imageThumb);
    prefetchFullModalRoute(router, modalHref);
  }, [imageThumb, modalHref, router]);

  useEffect(() => {
    const link = linkRef.current;
    if (!link || typeof IntersectionObserver === 'undefined') return undefined;

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        prefetchRoute();
        observer.disconnect();
      }
    }, { rootMargin: '25% 0px' });

    observer.observe(link);
    return () => observer.disconnect();
  }, [prefetchRoute]);

  return (
    <Link
      ref={linkRef}
      {...props}
      href={modalHref}
      as={canonicalHref}
      prefetch={false}
      scroll={scroll}
      onFocus={(event: FocusEvent<HTMLAnchorElement>) => {
        prefetchRoute();
        onFocus?.(event);
      }}
      onMouseEnter={(event: MouseEvent<HTMLAnchorElement>) => {
        prefetchRoute();
        onMouseEnter?.(event);
      }}
      onTouchStart={(event: TouchEvent<HTMLAnchorElement>) => {
        prefetchRoute();
        onTouchStart?.(event);
      }}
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
          imageThumb,
          imageSize: imageThumbSize,
          label,
        });
      }}
    />
  );
}
