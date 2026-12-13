'use client';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { fork } from '@daoyuan/effect-kit/run';

/**
 * Reads an SWR read again from a retry button. A failed retry lands in the
 * read's SWR error state, which the view shows, and its request transport
 * reports it, so nobody waits for the answer here.
 */
export function retryRead(revalidate: () => Promise<unknown>): void {
  // The read's own error state answers a failed retry.
  fork(portStep(revalidate).pipe(Effect.ignore));
}
