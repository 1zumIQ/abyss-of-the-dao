'use client';

import { useEffect, type ReactNode } from 'react';
import { useActivateApplauseStore } from './ApplauseProvider';

export function ApplauseCoreBoundary({
  children,
  enabled = true,
  publishedVersionKeys,
}: {
  children: ReactNode;
  enabled?: boolean;
  publishedVersionKeys: readonly string[];
}) {
  const activate = useActivateApplauseStore();

  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    void import('./client-store').then(({ ApplauseStore }) => {
      if (active) {
        activate(() => new ApplauseStore(undefined, publishedVersionKeys));
      }
    });
    return () => {
      active = false;
    };
  }, [activate, enabled, publishedVersionKeys]);

  return children;
}
