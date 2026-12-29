'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import {
  IntentPrefetchLink,
  type IntentPrefetchLinkProps,
} from '@daoyuan/ui/intent-prefetch-link';
import { createContext, useCallback, useContext, useTransition, type ReactNode } from 'react';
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
  const { localizeHref } = useLocale();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const navigate = useCallback<Navigate>((href, { replace, scroll }) => startTransition(() => {
    const target = localizeHref(href) as Route;
    if (replace) router.replace(target, { scroll });
    else router.push(target, { scroll });
  }), [localizeHref, router]);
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

function isProtectedWorkshopRoute(href: string): boolean {
  const pathname = href.split(/[?#]/u, 1)[0] ?? '';
  return PROTECTED_WORKSHOP_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * Prefetches on intent only. Public destinations load their complete route;
 * protected destinations load only their loading shell, so authoring data and
 * access decisions still wait for the navigation itself.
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
    if (cancelled || !navigate || !MAIN_DESTINATIONS.has(href)) return;
    event.preventDefault();
    navigate(href as Route, { replace: props.replace, scroll: props.scroll });
  };
  const navigationProps = navigate ? { onNavigate: handleNavigate } : onNavigate ? { onNavigate } : {};
  return (
    <IntentPrefetchLink<RouteType>
      {...props}
      {...navigationProps}
      href={href}
      prefetchMode={isProtectedWorkshopRoute(href) ? 'auto' : 'full'}
    />
  );
}
