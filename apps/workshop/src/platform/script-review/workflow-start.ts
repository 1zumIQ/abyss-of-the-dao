import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { isScriptReviewAttemptPending } from '@daoyuan/script-review/server/drizzle-persistence';
import { startWorkshopWorkflow, type WorkshopWorkflowBindings } from '#workshop/provider/workflow-start';
import { withWorkshopDb } from '@/platform/database';

/** Starts the current pending attempt after admission has committed. */
export function startWorkshopScriptReview(
  attemptId: string,
  environment: Readonly<Record<string, string | undefined>> = process.env,
  bindings?: WorkshopWorkflowBindings,
): Promise<void> {
  return runPromise(Effect.gen(function* () {
    const pending = yield* portStep(() => withWorkshopDb(
      (database) => isScriptReviewAttemptPending(database, attemptId),
      environment,
    ));
    if (pending) yield* portStep(() => startWorkshopWorkflow({ kind: 'script_review', attemptId }, bindings));
  }));
}
