'use client';

import { useLocale, useLocalizedHref } from '@daoyuan/i18n/react';
import type { Route } from 'next';
import Link, { type LinkProps } from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, type ComponentPropsWithoutRef } from 'react';

export type PageLinkProps<RouteType extends string = string> =
  Omit<ComponentPropsWithoutRef<typeof Link>, 'href'> & {
    href: Extract<LinkProps<RouteType>['href'], string>;
  };

/** A link to a page of this app, at its address in the current language. */
export function PageLink<RouteType extends string = string>({ href, ...props }: PageLinkProps<RouteType>) {
  return <Link {...props} href={useLocalizedHref(href) as LinkProps<RouteType>['href']} />;
}

/**
 * The router of a control that opens a page without being a link, such as a
 * menu item: each path goes to its address in the current language, the one a
 * `PageLink` there would open and prefetch.
 */
export function usePageRouter(): Pick<ReturnType<typeof useRouter>, 'prefetch' | 'push' | 'replace'> {
  const router = useRouter();
  const { localizeHref } = useLocale();
  return useMemo(() => ({
    prefetch: (href, ...options) => router.prefetch(localizeHref(href) as Route, ...options),
    push: (href, ...options) => router.push(localizeHref(href) as Route, ...options),
    replace: (href, ...options) => router.replace(localizeHref(href) as Route, ...options),
  }), [localizeHref, router]);
}
