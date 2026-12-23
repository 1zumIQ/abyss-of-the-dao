import 'server-only';

import { hasWorkshopCapability, type WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type {
  ScriptReviewAnalysisView,
  ScriptReviewAvailableAnalysisView,
} from '@daoyuan/script-review/domain/analysis-view';
import { scriptReviewAttemptSettled } from '@daoyuan/script-review/domain/attempt';
import type { ScriptReviewDecisionRecord } from '@daoyuan/script-review/domain/decision-evidence';
import { scriptReviewFailedToolStages } from '@daoyuan/script-review/domain/report-view';
import * as Effect from 'effect/Effect';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

import type {
  ScriptReviewAttempt,
  ScriptReviewAttemptPersistence,
  ScriptReviewDecisionEvidencePersistence,
  ScriptReviewPersistenceFailureCode,
  ScriptReviewPersistenceResult,
} from './persistence';
import { readScriptReviewReport, type ScriptReviewReportReader } from './report-storage';
import { mintScriptReviewViewToken } from './view-token';

/** A database read answered that the submission's analysis facts are not usable. */
export class ScriptReviewFactsUnreadable extends Error {
  readonly _tag = 'ScriptReviewFactsUnreadable';

  constructor(readonly reason: ScriptReviewPersistenceFailureCode, options?: ErrorOptions) {
    super('Script Review facts could not be read', options);
    this.name = 'ScriptReviewFactsUnreadable';
  }
}

/** The submission whose access Review already authorized, with its submitted snapshot. */
export type ScriptReviewAnalysisSubmission = Readonly<{
  submissionId: string;
  snapshotHash: string;
}>;

/**
 * The database facts of one submission's analysis view, read inside the
 * page's read transaction; `present` turns them into the view after it.
 */
export type ScriptReviewAnalysisFacts =
  | Readonly<{ kind: 'not_applicable' }>
  | Readonly<{
      kind: 'unavailable';
      submissionId: string;
      decisionRecord: ScriptReviewDecisionRecord | null;
    }>
  | Readonly<{
      kind: 'available';
      submissionId: string;
      latest: ScriptReviewAttempt | null;
      scriptNames: Readonly<Record<string, string>>;
      decisionRecord: ScriptReviewDecisionRecord | null;
      canManage: boolean;
    }>;

/** Which part of a submission's analysis could not be shown. `script_names` only costs the report its labels. */
export type ScriptReviewUnavailablePart = Readonly<{
  part: 'attempts' | 'decision_evidence' | 'script_entries' | 'script_names' | 'report';
  submissionId: string;
  attemptId?: string;
}>;

export type ScriptReviewAnalysisReader<Transaction> = Readonly<{
  readFacts: (
    actor: WorkshopActor,
    transaction: Transaction,
    submission: ScriptReviewAnalysisSubmission,
  ) => Promise<ScriptReviewAnalysisFacts>;
  present: (facts: ScriptReviewAnalysisFacts, reports: ScriptReviewReportReader) => Promise<ScriptReviewAnalysisView>;
}>;

/**
 * Reads the advisory analysis view Review pages show beside a submission.
 * Facts come from the database in the caller's read transaction; the report
 * is read and verified afterwards, so private storage IO never holds a
 * transaction open. The view's token names exactly what it shows, including
 * whether the report could be delivered.
 */
export function createScriptReviewAnalysisReader<Transaction>(options: Readonly<{
  attempts: Pick<
    ScriptReviewAttemptPersistence<Transaction>,
    'listSubmissionAttempts' | 'readSubmissionScriptEntryIds' | 'readSubmissionScriptNames'
  >;
  evidence: Pick<ScriptReviewDecisionEvidencePersistence<Transaction>, 'readSubmissionDecisionEvidence'>;
  /** Observes a part of the analysis that could not be read or verified; the view shows it unavailable. */
  onUnavailable?: (error: unknown, part: ScriptReviewUnavailablePart) => void;
}>): ScriptReviewAnalysisReader<Transaction> {
  /** A fact's value, or `null` once its failed read is observed. */
  function known<Value>(
    read: ScriptReviewPersistenceResult<Value>,
    part: ScriptReviewUnavailablePart,
  ): Readonly<{ value: Value }> | null {
    if (read.ok) return read;
    options.onUnavailable?.(new ScriptReviewFactsUnreadable(read.code, { cause: read.cause }), part);
    return null;
  }

  const readFacts = Effect.fn('script-review.read-facts')(function* (
    actor: WorkshopActor,
    transaction: Transaction,
    { submissionId, snapshotHash }: ScriptReviewAnalysisSubmission,
  ): Effect.fn.Return<ScriptReviewAnalysisFacts, unknown> {
    const listed = known(
      yield* portStep(() => options.attempts.listSubmissionAttempts(transaction, submissionId)),
      { part: 'attempts', submissionId },
    );
    const recorded = known(
      yield* portStep(() => options.evidence.readSubmissionDecisionEvidence(transaction, submissionId)),
      { part: 'decision_evidence', submissionId },
    );
    const decisionRecord = recorded?.value ?? null;
    if (listed === null || recorded === null) return { kind: 'unavailable', submissionId, decisionRecord };
    const latest = listed.value.at(-1) ?? null;
    if (latest === null) {
      const scripts = known(yield* portStep(() => options.attempts.readSubmissionScriptEntryIds(
        transaction,
        { submissionId, expectedSnapshotHash: snapshotHash },
      )), { part: 'script_entries', submissionId });
      if (scripts === null) return { kind: 'unavailable', submissionId, decisionRecord };
      if (scripts.value.length === 0) return { kind: 'not_applicable' };
    }
    let scriptNames: Readonly<Record<string, string>> = {};
    if (latest !== null && latest.report !== null) {
      // Names only label the report; without them it identifies scripts by entry ID.
      scriptNames = known(yield* portStep(() => options.attempts.readSubmissionScriptNames(
        transaction,
        { submissionId, expectedSnapshotHash: snapshotHash },
      )), { part: 'script_names', submissionId, attemptId: latest.attemptId })?.value ?? {};
    }
    return {
      kind: 'available',
      submissionId,
      latest,
      scriptNames,
      decisionRecord,
      canManage: hasWorkshopCapability(actor, 'manage_script_review'),
    };
  });

  const readReport = Effect.fn('script-review.read-report')(function* (attempt: ScriptReviewAttempt, reports: ScriptReviewReportReader) {
    const { report } = attempt;
    if (report === null || !scriptReviewAttemptSettled(attempt.status)) return { kind: 'none' } as const;
    return yield* readScriptReviewReport(reports, { ...attempt, report }).pipe(
      Effect.map((read) => ({ kind: 'present', report: read }) as const),
      Effect.catch((error) => Effect.sync(() => {
        options.onUnavailable?.(error, { part: 'report', attemptId: attempt.attemptId, submissionId: attempt.submissionId });
        return { kind: 'unavailable' } as const;
      })),
    );
  });

  const present = Effect.fn('script-review.present')(function* (
    facts: ScriptReviewAnalysisFacts,
    reports: ScriptReviewReportReader,
  ): Effect.fn.Return<ScriptReviewAnalysisView, unknown> {
    if (facts.kind === 'not_applicable') return { state: 'not_applicable' };
    const { submissionId, decisionRecord } = facts;
    if (facts.kind === 'unavailable') {
      return {
        state: 'unavailable',
        viewToken: mintScriptReviewViewToken(submissionId, { kind: 'unavailable' }),
        decisionRecord,
      };
    }
    const { latest } = facts;
    if (latest === null) {
      return {
        state: 'available',
        viewToken: mintScriptReviewViewToken(submissionId, { kind: 'no_attempt' }),
        attempt: null,
        report: { kind: 'none' },
        scriptNames: {},
        decisionRecord,
        retry: null,
      };
    }
    const report = yield* readReport(latest, reports);
    return {
      state: 'available',
      viewToken: mintScriptReviewViewToken(submissionId, {
        kind: 'attempt',
        attemptId: latest.attemptId,
        status: latest.status,
        report: report.kind,
      }),
      attempt: {
        attemptId: latest.attemptId,
        status: latest.status,
        failure: latest.failure,
        origin: latest.reason === 'initial'
          ? { reason: 'initial' }
          : { reason: 'retry', bypassedStages: [...latest.bypassedToolStages] },
      },
      report,
      scriptNames: { ...facts.scriptNames },
      decisionRecord,
      retry: facts.canManage && latest.status === 'failed'
        ? {
            afterAttemptId: latest.attemptId,
            failedStages: report.kind === 'present' ? scriptReviewFailedToolStages(report.report) : [],
          }
        : null,
    } satisfies ScriptReviewAvailableAnalysisView;
  });

  return Object.freeze({ readFacts: promiseFunction(readFacts), present: promiseFunction(present) });
}
