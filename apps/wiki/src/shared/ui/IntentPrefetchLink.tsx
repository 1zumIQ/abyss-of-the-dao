'use client';

import Link from 'next/link';
import {
  useCallback,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type FocusEvent,
  type MouseEvent,
  type TouchEvent,
} from 'react';

type IntentPrefetchLinkProps = Omit<ComponentPropsWithoutRef<typeof Link>, 'prefetch'> & {
  onIntentPrefetch?: () => void;
};

function intentTargetKey(href: ComponentPropsWithoutRef<typeof Link>['href']): string {
  return typeof href === 'string' ? `string:${href}` : `object:${JSON.stringify(href)}`;
}

export function IntentPrefetchLink({
  href,
  onIntentPrefetch,
  onFocus,
  onMouseEnter,
  onTouchStart,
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

  return (
    <Link
      {...props}
      href={href}
      prefetch={activatedTarget === targetKey ? null : false}
      onFocus={(event: FocusEvent<HTMLAnchorElement>) => {
        enablePrefetch();
        onFocus?.(event);
      }}
      onMouseEnter={(event: MouseEvent<HTMLAnchorElement>) => {
        enablePrefetch();
        onMouseEnter?.(event);
      }}
      onTouchStart={(event: TouchEvent<HTMLAnchorElement>) => {
        enablePrefetch();
        onTouchStart?.(event);
      }}
    />
  );
}
