'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import {
  IntentPrefetchLink,
  type IntentPrefetchLinkProps,
} from '@daoyuan/ui/intent-prefetch-link';
import Link from 'next/link';
import { createContext, useContext, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { Route } from 'next';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';

type NavigationLinkProps<RouteType extends string = string> = Omit<
  IntentPrefetchLinkProps<RouteType>,
  'prefetchMode'
>;

const MAIN_DESTINATIONS = new Set(['/workshop', '/workshop/configurations', '/workshop/dashboard', '/workshop/admin/packages']);
type Navigate = (href: Route, options: { replace?: boolean; scroll?: boolean }) => void;
const NavigationContext = createContext<Navigate | null>(null);

/** A React transition stays mounted when the topbar menu closes. */
export function NavigationProgress({ children }: { children: ReactNode }) {
  const translateCopy = useTranslations(messages);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const navigate: Navigate = (href, { replace, scroll }) => startTransition(() => {
    if (replace) router.replace(href, { scroll });
    else router.push(href, { scroll });
  });
  return <NavigationContext.Provider value={navigate}>
    {children}
    {pending ? <div className="c-workshop-navigation-progress" role="status" aria-live="polite">
      <span className="c-workshop-navigation-progress__notice"><LoadingIcon />{translateCopy("workshopnavigationprogress.switchingPage")}</span>
    </div> : null}
  </NavigationContext.Provider>;
}

const PROTECTED_WORKSHOP_ROUTE_PREFIXES = [
  '/workshop/admin',
  '/workshop/create',
  '/workshop/dashboard',
  '/workshop/drafts',
  '/workshop/review',
] as const;

function routePathname<RouteType extends string>(
  href: NavigationLinkProps<RouteType>['href'],
): string {
  return typeof href === 'string'
    ? href.split(/[?#]/u, 1)[0] ?? ''
    : href.pathname ?? '';
}

function isProtectedWorkshopRoute<RouteType extends string>(
  href: NavigationLinkProps<RouteType>['href'],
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
export function NavigationLink<RouteType extends string = string>({
  href,
  onNavigate,
  ...props
}: NavigationLinkProps<RouteType>) {
  const navigate = useContext(NavigationContext);
  const handleNavigate: NavigationLinkProps<RouteType>['onNavigate'] = (event) => {
    let cancelled = false;
    onNavigate?.({ preventDefault: () => { cancelled = true; event.preventDefault(); } });
    if (cancelled || !navigate || typeof href !== 'string' || !MAIN_DESTINATIONS.has(href)) return;
    event.preventDefault();
    navigate(href as Route, { replace: props.replace, scroll: props.scroll });
  };
  const navigationProps = navigate ? { onNavigate: handleNavigate } : onNavigate ? { onNavigate } : {};
  if (isProtectedWorkshopRoute(href)) {
    return <Link {...props} {...navigationProps} href={href} prefetch={false} />;
  }

  return (
    <IntentPrefetchLink<RouteType>
      {...props}
      {...navigationProps}
      href={href}
      prefetchMode="full"
    />
  );
}
