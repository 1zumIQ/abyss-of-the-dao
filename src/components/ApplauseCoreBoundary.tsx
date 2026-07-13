'use client';

import { useLayoutEffect, type ReactNode } from 'react';
import { ApplauseStore } from '../applause/client-store';
import { useActivateApplauseStore } from './ApplauseProvider';

function createApplauseStore(): ApplauseStore {
  return new ApplauseStore();
}

export function ApplauseCoreBoundary({
  children,
  enabled = true,
}: {
  children: ReactNode;
  enabled?: boolean;
}) {
  const activate = useActivateApplauseStore();

  useLayoutEffect(() => {
    if (!enabled) return;
    activate(createApplauseStore);
  }, [activate, enabled]);

  return children;
}
