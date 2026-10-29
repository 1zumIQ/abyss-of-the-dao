import 'server-only';

import { v7 as uuidV7 } from 'uuid';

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
 * own transaction and dispatches it only after that commit. Scriptless
 * submissions admit nothing; a replay returns the existing attempt and
 * redrives its dispatch while it is still pending.
 */
export function createScriptReviewAdmission<Transaction>(options: Readonly<{
  persistence: ScriptReviewAttemptPersistence<Transaction>;
  runTransaction: <Result>(
    operation: (transaction: Transaction) => Promise<Result>,
  ) => Promise<Result>;
  dispatch: (attemptId: string) => Promise<unknown>;
}>): (submission: ScriptReviewCommittedSubmission) => Promise<ScriptReviewAttempt | null> {
  return async (submission) => {
    const record = Object.freeze({
      attemptId: uuidV7(),
      submissionId: submission.submissionId,
      expectedSnapshotHash: submission.snapshotHash,
      // The first-version review configuration that every new attempt records.
      reviewConfigurationId: 'script-review-v1',
      agentBypassThreshold: 1,
    });
    const attempt = await options.runTransaction(async (transaction) => {
      if (!admissionValue(await options.persistence.readSubmissionContainsScripts(transaction, record))) {
        return null;
      }
      return admissionValue(await options.persistence.admitInitialAttempt(transaction, record)).attempt;
    });
    if (attempt?.status === 'pending') await options.dispatch(attempt.attemptId);
    return attempt;
  };
}
