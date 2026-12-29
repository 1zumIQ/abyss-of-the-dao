'use client';

import * as Effect from 'effect/Effect';
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

/** Keep a failed chunk local to the component, so the page retains unsaved work. */
export function lazyWithFallback<Module, Props>(
  load: () => Promise<Module>,
  select: (module: Module) => ComponentType<Props>,
  unavailable: () => ComponentType<Props>,
): LazyExoticComponent<ComponentType<Props>> {
  return lazy(() => runPromise(portStep(load).pipe(
    Effect.map((module) => ({ default: select(module) })),
    Effect.catch((error) => Effect.sync(() => {
      globalThis.reportError(error);
      return { default: unavailable() };
    })),
  )));
}
