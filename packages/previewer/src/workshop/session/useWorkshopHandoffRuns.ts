'use client';

import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import type { OneShotHandoff } from '@daoyuan/previewer/workshop/client/one-shot-handoff';
import type { WorkshopPreviewContextValue } from './WorkshopPreviewContexts';

/**
 * Runs each Settings handoff once the Preview session can read Tavern. A
 * handoff is taken exactly once, so a remount never repeats it; settling a
 * run wakes the hook to take the next one. `run` is null outside a session.
 */
export function useWorkshopHandoffRuns<Handoff>(
  source: OneShotHandoff<Handoff>,
  preview: WorkshopPreviewContextValue,
  run: ((handoff: Handoff) => Effect.Effect<void>) | null,
): void {
  const pending = useSyncExternalStore(source.subscribe, source.has, () => false);
  // Claim each run synchronously; settling it wakes the effect to take the next handoff.
  const startedRun = useRef(-1);
  const [completedRuns, setCompletedRuns] = useState(0);
  const { analysis } = preview.state;
  const { bridge, operation } = preview.tavern;
  const sessionReady = bridge.status === 'ready'
    && analysis.reason !== 'initializing'
    && operation.status !== 'preparing'
    && operation.status !== 'applying';

  useEffect(() => {
    if (!pending || !sessionReady || run === null || startedRun.current === completedRuns) return;
    const handoff = source.take();
    if (handoff === null) return;
    startedRun.current = completedRuns;
    void runPromise(run(handoff).pipe(
      Effect.ensuring(Effect.sync(() => {
        setCompletedRuns((count) => count + 1);
      })),
    ));
  }, [completedRuns, pending, run, sessionReady, source]);
}
