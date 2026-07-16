'use client';

import Link from 'next/link';
import {
  useCallback,
  useState,
  type ComponentPropsWithoutRef,
  type FocusEvent,
  type MouseEvent,
  type TouchEvent,
} from 'react';

type IntentPrefetchLinkProps = Omit<ComponentPropsWithoutRef<typeof Link>, 'prefetch'>;

export function IntentPrefetchLink({
  onFocus,
  onMouseEnter,
  onTouchStart,
  ...props
}: IntentPrefetchLinkProps) {
  const [shouldPrefetch, setShouldPrefetch] = useState(false);
  const enablePrefetch = useCallback(() => setShouldPrefetch(true), []);

  return (
    <Link
      {...props}
      prefetch={shouldPrefetch ? null : false}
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
