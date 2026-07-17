'use client';

import { useCallback, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

export function useBackdropDismiss(onDismiss?: () => void) {
  const pressStartedOnBackdropRef = useRef(false);

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    pressStartedOnBackdropRef.current = event.target === event.currentTarget;
  }, []);

  const onPointerUp = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const shouldDismiss =
      pressStartedOnBackdropRef.current && event.target === event.currentTarget;
    pressStartedOnBackdropRef.current = false;
    if (shouldDismiss) onDismiss?.();
  }, [onDismiss]);

  const onPointerCancel = useCallback(() => {
    pressStartedOnBackdropRef.current = false;
  }, []);

  return { onPointerDown, onPointerUp, onPointerCancel };
}
