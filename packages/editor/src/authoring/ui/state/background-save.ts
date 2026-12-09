import * as Effect from 'effect/Effect';

import { fork, type EffectRunner } from '@daoyuan/effect-kit/run';

import type { DraftCoordinatorSnapshot, DraftSectionSnapshot } from './draft-mutation-coordinator';

/** Whether a section shows its failed save: an error to retry or a conflict to reload. */
export function sectionShowsSaveFailure(section: Pick<DraftSectionSnapshot, 'state'>): boolean {
  return section.state === 'error' || section.state === 'conflict';
}

/** Whether the Draft shows a failed save, which the save status presents with its recovery. */
export function draftShowsSaveFailure(snapshot: DraftCoordinatorSnapshot): boolean {
  return snapshot.blocked || Object.values(snapshot.sections).some(sectionShowsSaveFailure);
}

/**
 * Lets a save nobody awaits (autosave, Save now, a section unmounting) finish
 * on its own. The coordinator publishes a failed save as the section's error
 * or a blocked Draft before it rejects, and the save status offers Retry or
 * Reload, so that rejection repeats what the author already sees. A rejection
 * the coordinator did not publish is a bug: it is raised as an uncaught error,
 * which the page's failure reporter sees.
 */
export function settleBackgroundSave(
  save: Promise<void>,
  showsFailure: () => boolean,
  runner?: EffectRunner,
): void {
  fork(Effect.tryPromise({ try: () => save, catch: (cause) => cause }).pipe(
    Effect.catchIf(() => showsFailure(), () => Effect.void),
  ), runner === undefined ? {} : { runner });
}
