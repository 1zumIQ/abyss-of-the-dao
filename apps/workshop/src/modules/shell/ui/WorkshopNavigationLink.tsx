'use client';

import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import Link from 'next/link';
import type { ComponentPropsWithoutRef } from 'react';

type WorkshopNavigationLinkProps = Omit<
  ComponentPropsWithoutRef<typeof IntentPrefetchLink>,
  'prefetchMode'
>;

const PROTECTED_WORKSHOP_ROUTE_PREFIXES = [
  '/workshop/admin',
  '/workshop/create',
  '/workshop/dashboard',
  '/workshop/drafts',
  '/workshop/review',
] as const;

function routePathname(href: WorkshopNavigationLinkProps['href']): string {
  return typeof href === 'string'
    ? href.split(/[?#]/u, 1)[0] ?? ''
    : href.pathname ?? '';
}

function isProtectedWorkshopRoute(
  href: WorkshopNavigationLinkProps['href'],
): boolean {
  const pathname = routePathname(href);
  return PROTECTED_WORKSHOP_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * Keeps high-value public navigation on intent prefetch while protected
 * destinations wait for an explicit navigation before loading their route.
 */
export function WorkshopNavigationLink({
  href,
  ...props
}: WorkshopNavigationLinkProps) {
  if (isProtectedWorkshopRoute(href)) {
    return <Link {...props} href={href} prefetch={false} />;
  }

  return (
    <IntentPrefetchLink
      {...props}
      href={href}
      prefetchMode="full"
    />
  );
}
