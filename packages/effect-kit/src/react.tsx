'use client';

import * as Effect from 'effect/Effect';
import type * as Scope from 'effect/Scope';
import { createContext, useContext, useEffect, type DependencyList, type ReactNode } from 'react';

import { fork, liveRunner, type EffectRunner } from '@daoyuan/effect-kit/run';

const RunnerContext = createContext<EffectRunner>(liveRunner);

/** Replaces the runner for a subtree; tests provide `makeTestRunner().runner`. */
export function EffectRunnerProvider({ runner, children }: Readonly<{ runner: EffectRunner; children: ReactNode }>): ReactNode {
  return <RunnerContext.Provider value={runner}>{children}</RunnerContext.Provider>;
}

export function useEffectRunner(): EffectRunner {
  return useContext(RunnerContext);
}

/**
 * Runs timed or long-lived work for as long as the component is mounted and
 * `deps` are unchanged. A change or an unmount interrupts it and closes its
 * scope, which releases every listener, timer and request it acquired. The
 * work handles its own failures; one it leaves unhandled is raised as an
 * uncaught error.
 *
 * `make` is read when the work starts, like the callback of `useEffect`.
 */
export function useScopedEffect(make: () => Effect.Effect<void, never, Scope.Scope>, deps: DependencyList): void {
  const runner = useEffectRunner();
  useEffect(() => {
    const fiber = fork(Effect.scoped(make()), { runner });
    return () => { fiber.interruptUnsafe(); };
    // The caller's `deps` describe `make`, as with `useEffect`.
  }, [runner, ...deps]);
}
