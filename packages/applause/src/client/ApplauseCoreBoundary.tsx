'use client';

import { useEffect, type ReactNode } from 'react';
import { useEffectRunner } from '@daoyuan/effect-kit/react';
import { useActivateApplauseStore } from './ApplauseProvider';

export function ApplauseCoreBoundary({
  children,
  enabled = true,
}: {
  children: ReactNode;
  enabled?: boolean;
}) {
  const activate = useActivateApplauseStore();
  const runner = useEffectRunner();

  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    void import('./client-store').then(({ ApplauseStore }) => {
      if (active) {
        activate(() => new ApplauseStore(undefined, runner));
      }
    });
    return () => {
      active = false;
    };
  }, [activate, enabled, runner]);

  return children;
}
