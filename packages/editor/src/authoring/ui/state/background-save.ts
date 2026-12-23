import * as Effect from 'effect/Effect';
import type * as Fiber from 'effect/Fiber';

import { fork, type EffectRunner } from '@daoyuan/effect-kit/run';

import { isFailureAnswered } from '../failures';

/**
 * Lets a save nobody awaits (autosave, Save now, a section unmounting) finish
 * on its own. The coordinator publishes a failed save as the section's error
 * or a blocked Draft before it rejects, and the save status offers Retry or
 * Reload, so that rejection repeats what the author already sees. The
 * coordinator marks such a rejection when it publishes it, so an edit made
 * after the failure cannot hide it. A rejection it did not answer is a bug: it
 * is raised as an uncaught error, which the page's failure reporter sees.
 */
export function settleBackgroundSave(save: Promise<void>, runner?: EffectRunner): Fiber.Fiber<void, unknown> {
  return fork(Effect.tryPromise({ try: () => save, catch: (cause) => cause }).pipe(
    // The coordinator already published this failure to the author, and raised it if it is a bug.
    Effect.catchIf(isFailureAnswered, () => Effect.void),
  ), runner === undefined ? {} : { runner });
}
