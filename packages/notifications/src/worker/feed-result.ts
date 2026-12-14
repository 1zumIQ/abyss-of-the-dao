import 'server-only';

import * as Effect from 'effect/Effect';

import { awaitPort } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

/** Only the envelope data crosses the service binding. The Feed RPC disposer belongs to this hop. */
export function forwardFeedResult(call: Promise<object>): Promise<object> {
  return runPromise(Effect.acquireUseRelease(
    awaitPort(call),
    (result) => Effect.sync((): object => structuredClone(result)),
    (result) => Effect.sync(() => {
      const dispose = Symbol.dispose in result ? result[Symbol.dispose] : undefined;
      if (typeof dispose === 'function') dispose.call(result);
    }),
  ));
}
