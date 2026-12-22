import 'server-only';

import { v7 as uuidV7 } from 'uuid';

import {
  SCRIPT_REVIEW_AGENT_BYPASS_THRESHOLD,
  SCRIPT_REVIEW_CONFIGURATION_ID,
} from '@daoyuan/script-review/domain/attempt';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep, withLent } from '@daoyuan/effect-kit/ports';

import type {
  ScriptReviewAttempt,
  ScriptReviewAttemptPersistence,
  ScriptReviewPersistenceFailureCode,
  ScriptReviewPersistenceResult,
} from './persistence';

/** A committed frozen Submission, as its admitting request observed it. */
export type ScriptReviewCommittedSubmission = Readonly<{
  submissionId: string;
  snapshotHash: string;
}>;

export class ScriptReviewAdmissionError extends Error {
  readonly _tag = 'ScriptReviewAdmissionError';

  constructor(readonly code: ScriptReviewPersistenceFailureCode, options?: ErrorOptions) {
    super(`Script Review admission failed: ${code}`, options);
    this.name = 'ScriptReviewAdmissionError';
  }
}

function admissionValue<Value>(result: ScriptReviewPersistenceResult<Value>): Value {
  if (result.ok) return result.value;
  throw new ScriptReviewAdmissionError(result.code, { cause: result.cause });
}

/**
 * Admits the initial analysis of a committed script-bearing Submission in its
 * own transaction and starts it only after that commit. Scriptless
 * submissions admit nothing; a replay returns the existing attempt and
 * retries startup while it is still pending.
 */
export function createScriptReviewAdmission<Transaction>(options: Readonly<{
  persistence: ScriptReviewAttemptPersistence<Transaction>;
  runTransaction: <Result>(
    operation: (transaction: Transaction) => Promise<Result>,
  ) => Promise<Result>;
  start: (attemptId: string) => Promise<void>;
}>): (submission: ScriptReviewCommittedSubmission) => Promise<ScriptReviewAttempt | null> {
  return (submission) => runPromise(Effect.gen(function* () {
    const record = Object.freeze({
      attemptId: uuidV7(),
      submissionId: submission.submissionId,
      expectedSnapshotHash: submission.snapshotHash,
      reviewConfigurationId: SCRIPT_REVIEW_CONFIGURATION_ID,
      agentBypassThreshold: SCRIPT_REVIEW_AGENT_BYPASS_THRESHOLD,
    });
    const attempt = yield* withLent<Transaction, ScriptReviewAttempt | null>((use) => options.runTransaction(use), Effect.fn('script-review.admit-initial')(function* (transaction: Transaction) {
      const scripts = admissionValue(
        yield* portStep(() => options.persistence.readSubmissionScriptEntryIds(transaction, record)),
      );
      if (scripts.length === 0) return null;
      return admissionValue(yield* portStep(() => options.persistence.admitInitialAttempt(transaction, record))).attempt;
    }));
    if (attempt?.status === 'pending') yield* portStep(() => options.start(attempt.attemptId));
    return attempt;
  }));
}
