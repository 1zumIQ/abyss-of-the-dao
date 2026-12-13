import * as Effect from 'effect/Effect';

import { fork, type EffectRunner } from '@daoyuan/effect-kit/run';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';

import { authoringRequestFailureRecorded } from '../failures';
import { saveFailureShown, type DraftStructuralOperation } from './draft-mutation-coordinator';

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/**
 * Lets a Draft command a button starts and nobody awaits (deleting or
 * converting an entry) finish on its own. Before the command rejects, the
 * coordinator shows a failure it can answer with a recovery, and the request
 * client reports a failed request by its own rule. Any other failure left the
 * author without an answer, so it is reported once under the command's
 * operation; the button already returned to its idle state.
 */
export function settleDraftCommand(
  command: Effect.Effect<unknown, unknown>,
  operation: DraftStructuralOperation,
  runner?: EffectRunner,
): void {
  fork(command.pipe(Effect.catch((error: unknown) => Effect.sync(() => {
    if (saveFailureShown(error) || authoringRequestFailureRecorded(error) || isAbort(error)) return;
    reportWorkshopClientFailure(error, { subsystem: 'authoring', operation });
  }))), { runner });
}

/**
 * Reports a Back, Forward or history traversal the editor held to save the
 * Draft and then could not replay, which leaves the author on the editor with
 * their changes saved. An abort is not a failure: a later navigation replaced
 * this one, or the editor closed before it could replay.
 */
export function reportDraftNavigationReplayFailure(error: unknown): void {
  if (isAbort(error)) return;
  reportWorkshopClientFailure(error, { subsystem: 'authoring', operation: 'replay_draft_navigation' });
}
