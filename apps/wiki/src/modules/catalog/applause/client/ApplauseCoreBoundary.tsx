'use client';

import { useEffect, type ReactNode } from 'react';
import { useActivateApplauseStore } from './ApplauseProvider';

export function ApplauseCoreBoundary({
  children,
  enabled = true,
}: {
  children: ReactNode;
  enabled?: boolean;
}) {
  const activate = useActivateApplauseStore();

  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    void import('./client-store').then(({ ApplauseStore }) => {
      if (active) {
        activate(() => new ApplauseStore(undefined));
      }
    });
    return () => {
      active = false;
    };
  }, [activate, enabled]);

  return children;
}
