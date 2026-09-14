'use client';

import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';
import { holdGridReflow } from '@daoyuan/ui/grid-reflow';

/** Every click commits immediately; live CSS handles reversal. The shared
 * scroll guard also covers sidebars beside ordinary (non-virtualized) content. */
export function useSidebarState(initialState: boolean) {
  const [state, setState] = useState(initialState);
  const release = useRef<(() => void) | undefined>(undefined);
  const timer = useRef<number | undefined>(undefined);
  const change = useCallback((next: SetStateAction<boolean>) => {
    release.current ??= holdGridReflow();
    window.clearTimeout(timer.current);
    setState(next);
    const duration = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0
      : Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--grid-sidebar-duration')) || 300;
    timer.current = window.setTimeout(() => {
      release.current?.();
      release.current = undefined;
    }, duration + 50);
  }, []);
  useEffect(() => () => {
    window.clearTimeout(timer.current);
    release.current?.();
  }, []);
  return [state, change] as const;
}
