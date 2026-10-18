'use client';

import { useCallback, useRef } from 'react';
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';

export function useBackdropDismiss(onDismiss?: () => void) {
  const pressStartedOnBackdropRef = useRef(false);
  const pressEndedOnBackdropRef = useRef(false);

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    pressStartedOnBackdropRef.current = event.target === event.currentTarget;
    pressEndedOnBackdropRef.current = false;
  }, []);

  const onPointerUp = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    pressEndedOnBackdropRef.current = event.target === event.currentTarget;
  }, []);

  const onClick = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    const isBackdropTarget = event.target === event.currentTarget;
    const shouldDismiss =
      pressStartedOnBackdropRef.current &&
      pressEndedOnBackdropRef.current &&
      isBackdropTarget;
    pressStartedOnBackdropRef.current = false;
    pressEndedOnBackdropRef.current = false;

    // Keep the overlay mounted until it consumes the synthesized click.
    // Unmounting during pointerup can retarget that click to a background card.
    event.stopPropagation();
    if (isBackdropTarget) event.preventDefault();
    if (shouldDismiss) onDismiss?.();
  }, [onDismiss]);

  const onPointerCancel = useCallback(() => {
    pressStartedOnBackdropRef.current = false;
    pressEndedOnBackdropRef.current = false;
  }, []);

  return { onPointerDown, onPointerUp, onPointerCancel, onClick };
}
