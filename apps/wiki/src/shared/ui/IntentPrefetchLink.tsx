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
  onBlur,
  onIntentPrefetch,
  onMouseLeave,
  onTouchCancel,
  onTouchEnd,
  prefetchMode = 'auto',
  ...props
}: IntentPrefetchLinkProps) {
  const targetKey = intentTargetKey(href);
  const activatedTargetRef = useRef<string | null>(null);
  const [activatedTarget, setActivatedTarget] = useState<string | null>(null);
  const enablePrefetch = useCallback(() => {
    if (activatedTargetRef.current === targetKey) return;
    activatedTargetRef.current = targetKey;
    setActivatedTarget(targetKey);
    onIntentPrefetch?.();
  }, [onIntentPrefetch, targetKey]);
  const disablePrefetch = useCallback(() => {
    activatedTargetRef.current = null;
    setActivatedTarget((currentTarget) => (
      currentTarget === targetKey ? null : currentTarget
    ));
  }, [targetKey]);

  return (
    <IntentLink
      {...props}
      href={href}
      prefetch={activatedTarget === targetKey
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
