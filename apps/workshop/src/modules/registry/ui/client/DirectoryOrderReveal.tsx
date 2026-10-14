'use client';

import type { ReactNode } from 'react';

import { REVEAL_STATE_CLASS, useRevealPhase, REVEAL_TIMINGS } from '@daoyuan/ui/reveal';

import { DirectoryOrderSkeleton } from './DirectoryOrderSkeleton';

/**
 * Keep cards mounted but hidden, with normal thumbnail preloading, until ordering settles; the skeleton matches
 * SSR and the hydration frame. Reveal cards and fade the skeleton before unmounting it. Later waits repeat the
 * reveal; client-only returns that are already ready do not animate. The label explains the wait and is hidden
 * from accessibility during exit. Without successful script execution the skeleton remains; noscript covers only
 * disabled scripts. This known tradeoff is recorded in the specification.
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
      <noscript>
        <style>{'.c-directory-order__grid[hidden]{display:block!important}.c-directory-order__skeleton{display:none!important}'}</style>
      </noscript>
      <div className="c-directory-order__grid" hidden={phase === 'pending'}>{children}</div>
      {phase !== 'settled' && (
        <DirectoryOrderSkeleton exiting={phase === 'revealing'} itemCount={itemCount} label={label} />
      )}
    </div>
  );
}
