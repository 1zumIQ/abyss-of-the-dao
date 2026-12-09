'use client';
import * as Effect from 'effect/Effect';

import { useEffectRunner, useScopedEffect } from '@daoyuan/effect-kit/react';

import { sectionShowsSaveFailure, settleBackgroundSave } from './background-save';
import type { DraftSectionController } from './draft-editor-provider';

export const WORKSHOP_AUTOSAVE_DEBOUNCE_MS = 10_000;

/**
 * Saves a section a person edited once it has been quiet for the debounce.
 * Each change restarts the wait; an agent's edits are saved by the agent.
 */
export function useAutosave<Value>(
  controller: DraftSectionController<Value>,
): void {
  const { flush, readSnapshot, snapshot } = controller;
  const runner = useEffectRunner();
  const pending = snapshot.state === 'dirty' && snapshot.dirtyOrigin === 'human';
  useScopedEffect(() => {
    if (!pending) return Effect.void;
    return Effect.sleep(WORKSHOP_AUTOSAVE_DEBOUNCE_MS).pipe(Effect.andThen(Effect.sync(() => {
      // The save outlives this wait: the next render's state change must not cancel it.
      settleBackgroundSave(flush(), () => sectionShowsSaveFailure(readSnapshot()), runner);
    })));
  }, [flush, pending, readSnapshot, runner, snapshot.generation]);
}
