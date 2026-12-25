'use client';

import * as Effect from 'effect/Effect';
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

/**
 * `React.lazy` for a part the page can go on without. React rethrows a failed
 * import where the part renders, which replaces the whole page, and a chunk is
 * gone after a deployment. Here the failure is reported like an uncaught error
 * and `Fallback` renders in the part's place.
 */
export function lazyPart<Props extends object>(
  load: () => Promise<{ default: ComponentType<Props> }>,
  Fallback: ComponentType<Props>,
): LazyExoticComponent<ComponentType<Props>> {
  return lazy(() => runPromise(portStep(load).pipe(
    Effect.catch((error) => Effect.sync(() => {
      globalThis.reportError(error);
      return { default: Fallback };
    })),
  )));
}
