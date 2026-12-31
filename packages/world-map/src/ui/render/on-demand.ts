import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import * as Effect from 'effect/Effect';
import { RETRY_MS } from './pictures';

/** After so long they count as not to be had. A scene that waits for them comes to its end then, and gives the map back to the reader. */
const PATIENCE = '20 seconds';

/** Loads the shaders that only some readers need, once the first of them is asked for. The map begins without them. Where that fails it is tried again later, though a browser may remember a module that failed for as long as the page is open. */
export function createOnDemand<Shaders>(life: Lifetime, load: () => Promise<Shaders>, take: (shaders: Shaders) => void) {
  let state: 'unasked' | 'asked' | 'missing' = 'unasked';
  const retry = life.slot();
  return {
    get missing() { return state === 'missing'; },
    ask() {
      if (state !== 'unasked') return;
      state = 'asked';
      life.await(Effect.timeout(Effect.tryPromise(load), PATIENCE), (outcome) => {
        if (outcome.kind === 'succeeded') {
          take(outcome.value);
          return;
        }
        state = 'missing';
        retry.arm(RETRY_MS, () => { state = 'unasked'; });
      });
    },
  };
}
