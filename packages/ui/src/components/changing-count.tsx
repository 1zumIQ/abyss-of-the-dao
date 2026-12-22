'use client';

import { useState, type ReactNode } from 'react';

import { cn } from '@daoyuan/ui/cn';

/** Lifts a count into place when a filter or search changes it; the first count stays still. */
export function ChangingCount({ children, count }: Readonly<{
  children: ReactNode;
  count: number;
}>) {
  const [shownCount, setShownCount] = useState(count);
  const [changed, setChanged] = useState(false);
  if (shownCount !== count) {
    setShownCount(count);
    setChanged(true);
  }
  return (
    <span
      className={cn('c-changing-count', changed && 'is-changed')}
      onAnimationEnd={() => setChanged(false)}
    >
      {children}
    </span>
  );
}
