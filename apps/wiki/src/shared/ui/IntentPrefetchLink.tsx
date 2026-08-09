'use client';

import {
  useCallback,
  useRef,
  useState,
  type FocusEvent,
  type MouseEvent,
  type TouchEvent,
} from 'react';
import { IntentLink, type IntentLinkProps } from './IntentLink';

type IntentPrefetchLinkProps = Omit<IntentLinkProps, 'onIntent' | 'prefetch'> & {
  onIntentPrefetch?: () => void;
  prefetchMode?: 'auto' | 'full';
};

function intentTargetKey(href: IntentLinkProps['href']): string {
  return typeof href === 'string' ? `string:${href}` : `object:${JSON.stringify(href)}`;
}

export function IntentPrefetchLink({
  href,
  ...props
}: IntentPrefetchLinkProps) {
  return (
    <IntentPrefetchTargetLink
      key={intentTargetKey(href)}
      {...props}
      href={href}
    />
  );
}

function IntentPrefetchTargetLink({
  href,
  onBlur,
  onIntentPrefetch,
  onMouseLeave,
  onTouchCancel,
  onTouchEnd,
  prefetchMode = 'auto',
  ...props
}: IntentPrefetchLinkProps) {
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
    <IntentLink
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
