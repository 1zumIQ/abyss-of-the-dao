'use client';

import type { Route } from 'next';
import { publicPathname } from '@daoyuan/i18n/routing';
import { isPlainPrimaryClick } from '@daoyuan/ui/plain-primary-click';
import { useRouter } from 'next/navigation';
import {
  useCallback,
  useTransition,
  type MouseEvent,
} from 'react';

export type AnchorClickTarget = {
  anchor: HTMLAnchorElement;
  url: URL;
  /** The destination's page, whatever the language of its address. */
  pathname: string;
};

/**
 * The same-origin destination of a plain primary click on an anchor inside a
 * region, or null when the browser, the anchor's own Link or the current
 * document should handle it: modified clicks, other windows, downloads,
 * fragment links, other origins and the current location.
 */
export function regionAnchorClickTarget(event: MouseEvent<HTMLElement>): AnchorClickTarget | null {
  if (!isPlainPrimaryClick(event)) return null;
  if (typeof window === 'undefined' || !(event.target instanceof Element)) return null;

  const anchor = event.target.closest('a[href]');
  if (!(anchor instanceof HTMLAnchorElement)) return null;
  if ((anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download')) return null;

  const href = anchor.getAttribute('href');
  if (!href || href.startsWith('#')) return null;

  const url = new URL(href, window.location.href);
  if (url.origin !== window.location.origin) return null;
  return { anchor, url, pathname: publicPathname(url.pathname) };
}

/**
 * Whether a URL only differs from the current location by its fragment. An
 * unprefixed link names the page the visitor sees at its locale address.
 */
export function isCurrentDocumentLocation(url: URL): boolean {
  return publicPathname(url.pathname) === publicPathname(window.location.pathname)
    && url.search === window.location.search;
}

/**
 * Client navigation owned by one page region. The push runs in a React
 * transition, so `pending` stays true until the destination commits; the
 * region shows its pending state in place while the current content keeps
 * its size.
 */
export function useRegionNavigation(): {
  pending: boolean;
  push: (href: string) => void;
} {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const push = useCallback((href: string) => {
    startTransition(() => {
      router.push(href as Route);
    });
  }, [router]);
  return { pending, push };
}
