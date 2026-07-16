'use client';

import { useLayoutEffect, type ReactNode } from 'react';
import { ApplauseStore } from './client-store';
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

  useLayoutEffect(() => {
    if (!enabled) return;
    activate(() => new ApplauseStore(undefined, publishedVersionKeys));
  }, [activate, enabled, publishedVersionKeys]);

  return children;
}
