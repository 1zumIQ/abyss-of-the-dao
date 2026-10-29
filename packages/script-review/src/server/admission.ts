import 'server-only';

import { v7 as uuidV7 } from 'uuid';

import {
  SCRIPT_REVIEW_AGENT_BYPASS_THRESHOLD,
  SCRIPT_REVIEW_CONFIGURATION_ID,
} from '@daoyuan/script-review/domain/attempt';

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
      reviewConfigurationId: SCRIPT_REVIEW_CONFIGURATION_ID,
      agentBypassThreshold: SCRIPT_REVIEW_AGENT_BYPASS_THRESHOLD,
    });
    const attempt = await options.runTransaction(async (transaction) => {
      const scripts = admissionValue(
        await options.persistence.readSubmissionScriptEntryIds(transaction, record),
      );
      if (scripts.length === 0) return null;
      return admissionValue(await options.persistence.admitInitialAttempt(transaction, record)).attempt;
    });
    if (attempt?.status === 'pending') await options.dispatch(attempt.attemptId);
    return attempt;
  };
}
