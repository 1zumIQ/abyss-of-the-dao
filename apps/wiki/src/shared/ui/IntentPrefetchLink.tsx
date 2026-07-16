'use client';

import Link from 'next/link';
import { useCallback, useState, type ComponentPropsWithoutRef } from 'react';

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
      onFocus={(event) => {
        enablePrefetch();
        onFocus?.(event);
      }}
      onMouseEnter={(event) => {
        enablePrefetch();
        onMouseEnter?.(event);
      }}
      onTouchStart={(event) => {
        enablePrefetch();
        onTouchStart?.(event);
      }}
    />
  );
}
