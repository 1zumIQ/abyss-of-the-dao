'use client';

import type { ReactNode } from 'react';

import { REVEAL_STATE_CLASS, useRevealPhase, REVEAL_TIMINGS } from '@daoyuan/ui/reveal';

import { DirectoryOrderSkeleton } from './DirectoryOrderSkeleton';

/**
 * Keeps cards mounted but hidden while the visit's order still waits for data; server markup never waits. Reveal
 * cards and fade the skeleton before unmounting it. Later waits repeat the reveal; client-only returns that are
 * already ready do not animate. The label explains the wait and is hidden from accessibility during exit.
 */
export function DirectoryOrderReveal({
  orderPending,
  itemCount,
  label,
  children,
}: Readonly<{
  orderPending: boolean;
  /** Visible directory item count caps skeleton size for small result sets. */
  itemCount: number;
  /** Screen-reader waiting reason, defaulting to directory arrangement. */
  label?: string;
  children: ReactNode;
}>) {
  const phase = useRevealPhase(orderPending);

  return (
    <div
      className={`c-directory-order${phase === 'revealing' ? ` ${REVEAL_STATE_CLASS}` : ''}`}
      style={REVEAL_TIMINGS}
    >
      <div className="c-directory-order__grid" hidden={phase === 'pending'}>{children}</div>
      {phase !== 'settled' && (
        <DirectoryOrderSkeleton exiting={phase === 'revealing'} itemCount={itemCount} label={label} />
      )}
    </div>
  );
}
