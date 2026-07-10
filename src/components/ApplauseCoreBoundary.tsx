'use client';

import { useLayoutEffect, type ReactNode } from 'react';
import { ApplauseStore } from '../applause/client-store';
import { useActivateApplauseStore } from './ApplauseProvider';

function createApplauseStore(): ApplauseStore {
  return new ApplauseStore();
}

export function ApplauseCoreBoundary({ children }: { children: ReactNode }) {
  const activate = useActivateApplauseStore();

  useLayoutEffect(() => {
    activate(createApplauseStore);
  }, [activate]);

  return children;
}
