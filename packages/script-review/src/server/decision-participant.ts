import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { scriptReviewViewTokenSchema } from '@daoyuan/script-review/domain/analysis-view';
import type {
  ScriptReviewDecisionAnalysisState,
  ScriptReviewShownState,
} from '@daoyuan/script-review/domain/decision-evidence';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { createDrizzleScriptReviewDecisionEvidencePersistence } from './drizzle-evidence-persistence';
import { createDrizzleScriptReviewAttemptPersistence } from './drizzle-persistence';
import type {
  ScriptReviewAttemptPersistence,
  ScriptReviewDecisionEvidencePersistence,
  ScriptReviewPersistenceFailureCode,
  ScriptReviewPersistenceResult,
} from './persistence';
import { scriptReviewViewTokenCandidates, type ScriptReviewViewTokenAttempt } from './view-token';

/**
 * The just-persisted decision, as Review hands it to an advisory participant
 * in the decision's transaction; the view token is the one the reviewer's
 * page sent, which only Script Review interprets.
 */
export type ScriptReviewDecisionSubject = Readonly<{
  decisionId: string;
  submissionId: string;
  packageRecordId: string;
  snapshotHash: string;
  /**
   * Whether the decided snapshot's frozen content has a script entry, as
   * Review derived it from the content it verified in this transaction.
   */
  containsScript: boolean;
  viewToken: string | null;
}>;

/** What the decision's transaction could read of the submission's analysis. */
export type ScriptReviewDecisionHistory =
  /** The attempt rows could not be read or verified. */
  | Readonly<{ kind: 'unavailable' }>
  /** No attempt exists and the submission has no script, so no analysis applies. */
  | Readonly<{ kind: 'scriptless' }>
  /** Every attempt, oldest first; none yet for a script submission whose analysis was not admitted. */
  | Readonly<{ kind: 'attempts'; attempts: readonly ScriptReviewViewTokenAttempt[] }>;

export type ScriptReviewDecisionEvidenceOutcome =
  /** No analysis applies, so nothing is recorded. */
  | Readonly<{ kind: 'accepted' }>
  /** The decision named a view this submission never offered; it must not commit. */
  | Readonly<{ kind: 'rejected' }>
  | Readonly<{ kind: 'record'; shown: ScriptReviewShownState; atDecision: ScriptReviewDecisionAnalysisState }>;

/** Decision evidence could not be read or written; the decision's transaction rolls back. */
export class ScriptReviewDecisionEvidenceError extends Error {
  constructor(readonly code: ScriptReviewPersistenceFailureCode, options?: ErrorOptions) {
    super(`Script Review decision evidence failed: ${code}`, options);
    this.name = 'ScriptReviewDecisionEvidenceError';
  }
}

/**
 * Derives the evidence a decision records from the view token its page sent
 * and the submission's analysis history. A missing token records that no view
 * was shown, a token is recorded only when it names a view this submission
 * could have offered, and a token cannot be verified against unreadable
 * attempts, so those record only that the analysis was unavailable.
 */
export function deriveScriptReviewDecisionEvidence(input: Readonly<{
  submissionId: string;
  viewToken: string | null;
  history: ScriptReviewDecisionHistory;
}>): ScriptReviewDecisionEvidenceOutcome {
  const { viewToken, history } = input;
  if (history.kind === 'unavailable') {
    return {
      kind: 'record',
      shown: { kind: viewToken === null ? 'not_shown' : 'unavailable' },
      atDecision: { kind: 'unavailable' },
    };
  }
  if (history.kind === 'scriptless') return { kind: viewToken === null ? 'accepted' : 'rejected' };
  const latest = history.attempts.at(-1);
  const atDecision: ScriptReviewDecisionAnalysisState = latest === undefined
    ? { kind: 'no_attempt' }
    : { kind: 'attempt', attemptId: latest.attemptId, status: latest.status };
  if (viewToken === null) return { kind: 'record', shown: { kind: 'not_shown' }, atDecision };
  const shown = scriptReviewViewTokenSchema.safeParse(viewToken).success
    ? scriptReviewViewTokenCandidates(input.submissionId, history.attempts).get(viewToken)
    : undefined;
  return shown === undefined ? { kind: 'rejected' } : { kind: 'record', shown, atDecision };
}

function evidenceValue<Value>(result: ScriptReviewPersistenceResult<Value>): Value {
  if (result.ok) return result.value;
  throw new ScriptReviewDecisionEvidenceError(result.code, { cause: result.cause });
}

/**
 * Records a fresh decision's analysis evidence in the decision's transaction.
 * It reads only attempt rows, never frozen content or a report: whether the
 * snapshot has a script comes from the content Review already verified, so a
 * decision commits without a second content read or private storage IO.
 * `rejected` makes Review roll the decision back; a persistence failure throws.
 */
export function createScriptReviewDecisionParticipant<Transaction>(options: Readonly<{
  attempts: Pick<ScriptReviewAttemptPersistence<Transaction>, 'listSubmissionAttempts'>;
  evidence: Pick<ScriptReviewDecisionEvidencePersistence<Transaction>, 'insertDecisionEvidence'>;
}>): (transaction: Transaction, subject: ScriptReviewDecisionSubject) => Promise<'accepted' | 'rejected'> {
  const readHistory = Effect.fn('script-review.read-history')(function* (
    transaction: Transaction,
    subject: ScriptReviewDecisionSubject,
  ): Effect.fn.Return<ScriptReviewDecisionHistory, unknown> {
    const listed = yield* portStep(() => options.attempts.listSubmissionAttempts(transaction, subject.submissionId));
    if (!listed.ok && listed.code === 'data_integrity') return { kind: 'unavailable' };
    const attempts = evidenceValue(listed);
    if (attempts.length > 0 || subject.containsScript) return { kind: 'attempts', attempts };
    return { kind: 'scriptless' };
  });

  return (transaction, subject) => runPromise(Effect.gen(function* () {
    const outcome = deriveScriptReviewDecisionEvidence({
      submissionId: subject.submissionId,
      viewToken: subject.viewToken,
      history: (yield* readHistory(transaction, subject)),
    });
    if (outcome.kind !== 'record') return outcome.kind;
    evidenceValue((yield* portStep(() => options.evidence.insertDecisionEvidence(transaction, {
      decisionId: subject.decisionId,
      submissionId: subject.submissionId,
      packageRecordId: subject.packageRecordId,
      shown: outcome.shown,
      atDecision: outcome.atDecision,
    }))));
    return 'accepted';
  }));
}

/** The decision participant Review's Drizzle decision step joins. */
export function createDrizzleScriptReviewDecisionParticipant(): (
  transaction: WorkshopDatabaseTransaction,
  subject: ScriptReviewDecisionSubject,
) => Promise<'accepted' | 'rejected'> {
  return createScriptReviewDecisionParticipant({
    attempts: createDrizzleScriptReviewAttemptPersistence(),
    evidence: createDrizzleScriptReviewDecisionEvidencePersistence(),
  });
}
