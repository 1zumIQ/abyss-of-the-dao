import * as Effect from 'effect/Effect';

import { untilAborted } from '@daoyuan/effect-kit/dom';
import { runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

/**
 * A device clock may run behind the server's. A freshly issued server
 * timestamp may lie up to this much beyond its protocol lifetime on the
 * client clock; local timers still end within that lifetime after receipt.
 * A timestamp already past on the client clock stays rejected, and the
 * server remains authoritative for every credential.
 */
export const CLIENT_CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1_000;

/** How long a preflight, a consumer requirement or a session confirmation may wait for the server. */
export const AUTH_PREFLIGHT_TIMEOUT_MS = 10 * 1_000;

/** Waits on the facade's clock; aborting `signal` ends the wait with its reason. */
export function waitFor(delayMs: number, signal: AbortSignal, runner: EffectRunner): Promise<void> {
  return runPromise(untilAborted(Effect.sleep(delayMs), signal, (aborted) => (
    aborted.reason instanceof Error ? aborted.reason : new DOMException('Auth attempt cancelled', 'AbortError')
  )), { runner });
}
