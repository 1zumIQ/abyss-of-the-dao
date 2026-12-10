'use client';

import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';

import { useTimerSlot } from '@daoyuan/effect-kit/react';
import { holdGridReflow } from '@daoyuan/ui/grid-reflow';

/** Every click commits immediately; live CSS handles reversal. The shared
 * scroll guard also covers sidebars beside ordinary (non-virtualized) content. */
export function useSidebarState(initialState: boolean) {
  const [state, setState] = useState(initialState);
  const release = useRef<(() => void) | undefined>(undefined);
  const releaseAfterMotion = useTimerSlot();
  const change = useCallback((next: SetStateAction<boolean>) => {
    release.current ??= holdGridReflow();
    setState(next);
    const duration = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0
      : Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--grid-sidebar-duration')) || 300;
    releaseAfterMotion.arm(duration + 50, () => {
      release.current?.();
      release.current = undefined;
    });
  }, [releaseAfterMotion]);
  useEffect(() => () => {
    releaseAfterMotion.clear();
    release.current?.();
  }, [releaseAfterMotion]);
  return [state, change] as const;
}
