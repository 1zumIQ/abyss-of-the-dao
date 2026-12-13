import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

/**
 * How long a rejected request was pending and whether the page fired
 * `pagehide` meanwhile, which separates document teardown, such as a reload
 * while a slow request is pending, from transport loss.
 */
export type RequestLifetimeFacts = Readonly<{ elapsedMs: number; pageHidden: boolean }>;

export type ObservedRequest<Value> =
  | Readonly<{ status: 'fulfilled'; value: Value }>
  | Readonly<{ status: 'rejected'; reason: unknown; lifetime: RequestLifetimeFacts }>;

/**
 * Awaits one request and observes `pagehide` only while it is pending. A
 * rejection keeps its original reason; the caller decides what it means.
 */
export function observeRequestLifetime<Value>(
  request: () => Promise<Value>,
): Promise<ObservedRequest<Value>> {
  const startedAt = performance.now();
  let pageHidden = false;
  const onPageHide = () => {
    pageHidden = true;
  };
  return runPromise(Effect.acquireUseRelease(
    Effect.sync(() => globalThis.addEventListener?.('pagehide', onPageHide)),
    () => portStep(request).pipe(Effect.match({
      onSuccess: (value): ObservedRequest<Value> => ({ status: 'fulfilled', value }),
      onFailure: (reason): ObservedRequest<Value> => ({
        status: 'rejected',
        reason,
        lifetime: { elapsedMs: Math.round(performance.now() - startedAt), pageHidden },
      }),
    })),
    () => Effect.sync(() => globalThis.removeEventListener?.('pagehide', onPageHide)),
  ));
}
