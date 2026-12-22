'use client';

import { useEffect, useState, type CSSProperties } from 'react';

import { useTimerSlot } from '@daoyuan/effect-kit/react';
import { isAppEntranceActive } from '@daoyuan/ui/app-entrance';

/** Single source of reveal timing for the Workshop catalog; the Wiki gallery keeps its own card timing (gallery-reveal.ts) and passes its window to useRevealPhase. reveal.css consumes injected custom properties instead of millisecond literals. The reveal window uses the same constants, so animation changes do not leave duplicate values to synchronize. */
const REVEAL_STAGGER_STEP_MS = 30;
const REVEAL_STAGGER_CAP_MS = 240;
const REVEAL_RISE_MS = 420;
const REVEAL_SKELETON_EXIT_DELAY_MS = 100;
const REVEAL_SKELETON_EXIT_MS = 300;
/** Quiet margin after the slowest card animation before removing the state class. */
const REVEAL_SETTLE_MARGIN_MS = 240;

/** Reveal window = max(staggered card rise, skeleton fade) + margin. Remove the state class when the window ends so filtering, sorting and scroll remounts do not replay the entrance. Export this derived value for tests instead of duplicating the numeric result. */
export const REVEAL_WINDOW_MS = Math.max(
  REVEAL_STAGGER_CAP_MS + REVEAL_RISE_MS,
  REVEAL_SKELETON_EXIT_DELAY_MS + REVEAL_SKELETON_EXIT_MS,
) + REVEAL_SETTLE_MARGIN_MS;

/** Card reveal delay increases with index up to a cap. */
export function revealDelayMs(index: number): string {
  return `${Math.min(index * REVEAL_STAGGER_STEP_MS, REVEAL_STAGGER_CAP_MS)}ms`;
}

type RevealTimingStyle = CSSProperties & Readonly<{
  '--reveal-rise-ms': string;
  '--reveal-skeleton-delay-ms': string;
  '--reveal-skeleton-exit-ms': string;
}>;

/** Inject into the c-reveal-completing host, matching the reveal.css rules. */
export const REVEAL_TIMINGS: RevealTimingStyle = Object.freeze({
  '--reveal-rise-ms': `${REVEAL_RISE_MS}ms`,
  '--reveal-skeleton-delay-ms': `${REVEAL_SKELETON_EXIT_DELAY_MS}ms`,
  '--reveal-skeleton-exit-ms': `${REVEAL_SKELETON_EXIT_MS}ms`,
});

export type RevealPhase = 'pending' | 'revealing' | 'settled';

/** Reveal state class used on each app's host container: the Wiki page root or Workshop overlay container. Keep this name synchronized with the matching reveal.css rule. */
export const REVEAL_STATE_CLASS = 'c-reveal-completing';

/**
 * Reveal phase machine. A consumer whose cards rise for longer passes its own window. If waiting becomes true again after mount, return to pending and replay the reveal when ready. A mount with no waiting, such as client-side navigation back, starts settled without an entrance animation.
 * Content that becomes ready behind the site preloader settles without a reveal: the entrance animates it.
 * Synchronize waiting during render so content visibility and the state class change in the same frame; the skeleton must not disappear before fading.
 */
export function useRevealPhase(pending: boolean, windowMs: number = REVEAL_WINDOW_MS): RevealPhase {
  const [phase, setPhase] = useState<RevealPhase>(() => (pending ? 'pending' : 'settled'));
  const [previousPending, setPreviousPending] = useState(pending);
  const settle = useTimerSlot();
  if (previousPending !== pending) {
    setPreviousPending(pending);
    setPhase((current) => (
      pending ? 'pending' : current === 'pending' ? 'revealing' : current
    ));
  }

  useEffect(() => {
    if (phase !== 'revealing') return undefined;
    // The site entrance brings in the content of a document load. A reveal still open when it ends would take the
    // cards back out and play them a second time.
    if (isAppEntranceActive()) {
      setPhase('settled');
      return undefined;
    }
    settle.arm(windowMs, () => setPhase('settled'));
    return () => settle.clear();
  }, [phase, settle, windowMs]);

  return phase;
}
