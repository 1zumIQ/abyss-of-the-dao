'use client';

import Link, { type LinkProps } from 'next/link';
import {
  useCallback,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type FocusEvent,
  type MouseEvent,
  type TouchEvent,
} from 'react';

export type IntentLinkProps<RouteType extends string = string> =
  Omit<ComponentPropsWithoutRef<typeof Link>, 'href'> & {
    href: LinkProps<RouteType>['href'];
    onIntent: () => void;
  };

/**
 * Reports mouse, keyboard, and touch intent on a Link while preserving the
 * caller's own event handlers. Touch suppresses the compatibility mouse and
 * focus events the browser synthesizes after `touchend`, so one tap cannot
 * leave a persistent navigation link in an active intent state.
 */
export function IntentLink<RouteType extends string = string>({
  onIntent,
  onBlur,
  onFocus,
  onMouseEnter,
  onMouseLeave,
  onTouchStart,
  ...props
}: IntentLinkProps<RouteType>) {
  const suppressCompatibilityMouseIntentRef = useRef(false);

  return (
    <Link
      {...props}
      onBlur={(event: FocusEvent<HTMLAnchorElement>) => {
        suppressCompatibilityMouseIntentRef.current = false;
        onBlur?.(event);
      }}
      onFocus={(event: FocusEvent<HTMLAnchorElement>) => {
        if (!suppressCompatibilityMouseIntentRef.current) {
          onIntent();
        }
        onFocus?.(event);
      }}
      onMouseEnter={(event: MouseEvent<HTMLAnchorElement>) => {
        if (!suppressCompatibilityMouseIntentRef.current) {
          onIntent();
        }
        onMouseEnter?.(event);
      }}
      onMouseLeave={(event: MouseEvent<HTMLAnchorElement>) => {
        suppressCompatibilityMouseIntentRef.current = false;
        onMouseLeave?.(event);
      }}
      onTouchStart={(event: TouchEvent<HTMLAnchorElement>) => {
        suppressCompatibilityMouseIntentRef.current = true;
        onIntent();
        onTouchStart?.(event);
      }}
    />
  );
}

export type IntentPrefetchLinkProps<RouteType extends string = string> = Omit<
  IntentLinkProps<RouteType>,
  'onIntent' | 'prefetch'
> & {
  onIntentPrefetch?: () => void;
  prefetchMode?: 'auto' | 'full';
};

function intentTargetKey<RouteType extends string>(
  href: IntentLinkProps<RouteType>['href'],
): string {
  return typeof href === 'string' ? `string:${href}` : `object:${JSON.stringify(href)}`;
}

/**
 * Intent-gated prefetch: the link starts inert (`prefetch={false}`) so it never
 * joins viewport batch prefetch. While pointer, keyboard, or touch intent is
 * active it enables Next's policy for that target only — `auto` keeps the
 * framework default (loading shell for dynamic routes), `full` forces the
 * complete route RSC. Ending intent (or changing the target href) revokes
 * future eligibility without canceling a request Next already started, so a
 * subsequent click can still reuse the completed prefetch.
 */
export function IntentPrefetchLink<RouteType extends string = string>({
  href,
  ...props
}: IntentPrefetchLinkProps<RouteType>) {
  return (
    <IntentPrefetchTargetLink<RouteType>
      key={intentTargetKey(href)}
      {...props}
      href={href}
    />
  );
}

function IntentPrefetchTargetLink<RouteType extends string = string>({
  href,
  onBlur,
  onIntentPrefetch,
  onMouseLeave,
  onTouchCancel,
  onTouchEnd,
  prefetchMode = 'auto',
  ...props
}: IntentPrefetchLinkProps<RouteType>) {
  const prefetchEnabledRef = useRef(false);
  const [prefetchEnabled, setPrefetchEnabled] = useState(false);
  const enablePrefetch = useCallback(() => {
    if (prefetchEnabledRef.current) return;
    prefetchEnabledRef.current = true;
    setPrefetchEnabled(true);
    onIntentPrefetch?.();
  }, [onIntentPrefetch]);
  const disablePrefetch = useCallback(() => {
    prefetchEnabledRef.current = false;
    setPrefetchEnabled(false);
  }, []);

  return (
    <IntentLink<RouteType>
      {...props}
      href={href}
      prefetch={prefetchEnabled
        ? prefetchMode === 'full'
          ? true
          : null
        : false}
      onIntent={enablePrefetch}
      onBlur={(event: FocusEvent<HTMLAnchorElement>) => {
        disablePrefetch();
        onBlur?.(event);
      }}
      onMouseLeave={(event: MouseEvent<HTMLAnchorElement>) => {
        disablePrefetch();
        onMouseLeave?.(event);
      }}
      onTouchCancel={(event: TouchEvent<HTMLAnchorElement>) => {
        disablePrefetch();
        onTouchCancel?.(event);
      }}
      onTouchEnd={(event: TouchEvent<HTMLAnchorElement>) => {
        disablePrefetch();
        onTouchEnd?.(event);
      }}
    />
  );
}
