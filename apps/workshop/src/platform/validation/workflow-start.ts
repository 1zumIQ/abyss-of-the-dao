import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { isValidationWorkflowStartPending } from '@daoyuan/validation/server/workflow-start';
import { startWorkshopWorkflow, type WorkshopWorkflowBindings } from '#workshop/provider/workflow-start';
import { withWorkshopDb } from '@/platform/database';

/** Starts the current, unexpired validation run after admission commits. */
export function startWorkshopValidation(
  validationRunId: string,
  environment: Readonly<Record<string, string | undefined>>,
  bindings?: WorkshopWorkflowBindings,
): Promise<void> {
  return runPromise(Effect.gen(function* () {
    if (yield* portStep(() => isValidationWorkflowStartPending(withWorkshopDb, validationRunId, environment))) {
      yield* portStep(() => startWorkshopWorkflow({ kind: 'validation', validationRunId }, bindings));
    }
  }));
}
