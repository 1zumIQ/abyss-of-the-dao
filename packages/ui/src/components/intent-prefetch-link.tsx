'use client';

import {
  useRef,
  useState,
  type FocusEvent,
  type MouseEvent,
  type TouchEvent,
} from 'react';

import { PageLink, type PageLinkProps } from '@daoyuan/ui/page-link';

export type IntentLinkProps<RouteType extends string = string> = PageLinkProps<RouteType> & {
  onIntent: () => void;
};

/**
 * Reports mouse, keyboard, and touch intent on a page link while preserving the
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
    <PageLink<RouteType>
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
  onBlur,
  onIntentPrefetch,
  onMouseLeave,
  onTouchCancel,
  onTouchEnd,
  prefetchMode = 'auto',
  ...props
}: IntentPrefetchLinkProps<RouteType>) {
  const [target, setTarget] = useState<string | null>(null);
  // A query change revokes the old intent without replacing a focused anchor.
  if (target !== null && target !== href) setTarget(null);
  const enablePrefetch = () => {
    if (target === href) return;
    setTarget(href);
    onIntentPrefetch?.();
  };
  const disablePrefetch = () => setTarget(null);

  return (
    <IntentLink<RouteType>
      {...props}
      href={href}
      prefetch={target === href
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
