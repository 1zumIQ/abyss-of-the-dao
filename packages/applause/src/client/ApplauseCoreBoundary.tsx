'use client';

import type { ReactNode } from 'react';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { useEffectRunner, useScopedEffect } from '@daoyuan/effect-kit/react';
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

  // An unmount or a change interrupts the load, so a late module activates nothing.
  useScopedEffect(() => (enabled
    ? Effect.map(Effect.orDie(portStep(() => import('./client-store'))), ({ ApplauseStore }) => {
      activate(() => new ApplauseStore(undefined, runner));
    })
    : undefined), [activate, enabled, runner]);

  return children;
}
