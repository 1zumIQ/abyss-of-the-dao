import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  createScriptReviewAdmission,
  ScriptReviewAdmissionError,
  type ScriptReviewCommittedSubmission,
} from '@daoyuan/script-review/server/admission';
import { createDrizzleScriptReviewAttemptPersistence } from '@daoyuan/script-review/server/drizzle-persistence';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { evaluateWorkshopScriptReviewAvailability } from '#workshop/provider/production-access';
import { deferWorkshopTask } from '#workshop/provider/request-lifecycle';
import { withWorkshopDb } from '@/platform/database';

import { startWorkshopScriptReview } from './workflow-start';

function reportAdmissionFailure(
  error: unknown,
  submission: ScriptReviewCommittedSubmission,
  phase: 'handoff' | 'admission' | 'start',
  attemptId?: string,
): void {
  const rejected = error instanceof ScriptReviewAdmissionError;
  reportWorkshopFailure(error, {
    boundary: 'next-request',
    subsystem: 'script_review',
    operation: 'admit_script_review',
    workItemId: submission.submissionId,
    ...(attemptId === undefined ? {} : { actionId: attemptId }),
    // A replay of the committed submission retries admission and startup.
    retryable: true,
    // A rejected admission rolled back and a failed handoff wrote nothing; a
    // failed start follows a committed attempt.
    outcome: phase === 'start'
      ? 'committed'
      : rejected || phase === 'handoff' ? 'not_submitted' : 'unknown',
    errorProjection: rejected
      ? { kind: 'ScriptReviewAdmissionError', code: error.code, phase }
      : { kind: 'UnknownFailure', phase },
  });
}

/**
 * Configured after-submit handoff: Script Review admits and starts its own
 * attempt after the response, while its Flagship availability is on. It never
 * throws, so analysis never changes the committed submission's response.
 */
export function deferWorkshopScriptReviewAdmission(
  submission: ScriptReviewCommittedSubmission,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): void {
  const admit = createScriptReviewAdmission({
    persistence: createDrizzleScriptReviewAttemptPersistence(),
    runTransaction: <Result>(
      operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
    ) => withWorkshopDb((database) => database.transaction(operation), environment),
    start: (attemptId) => runPromise(portStep(() => startWorkshopScriptReview(attemptId, environment)).pipe(
      Effect.catch((error) => Effect.sync(() => { reportAdmissionFailure(error, submission, 'start', attemptId); })),
    )),
  });
  try {
    deferWorkshopTask(() => runPromise(Effect.gen(function* () {
      // Unavailable Script Review admits nothing; earlier attempts still run and settle.
      if (!(yield* portStep(() => evaluateWorkshopScriptReviewAvailability()))) return;
      yield* portStep(() => admit(submission));
    }).pipe(
      Effect.catch((error) => Effect.sync(() => { reportAdmissionFailure(error, submission, 'admission'); })),
    )));
  } catch (error) {
    reportAdmissionFailure(error, submission, 'handoff');
  }
}
