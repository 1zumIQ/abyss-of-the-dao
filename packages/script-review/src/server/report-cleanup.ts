import 'server-only';

import {
  deleteScriptReviewReport,
  ScriptReviewReportDeleteUnconfirmedError,
  ScriptReviewReportIntegrityError,
  type ScriptReviewReportEraser,
} from './report-storage';
import type {
  ScriptReviewReportCleanupItem,
  ScriptReviewReportCleanupPersistence,
} from './report-cleanup-persistence';

/** Report objects deleted per delivery; more pending rows continue in a fresh delivery. */
const SCRIPT_REVIEW_REPORT_CLEANUP_BATCH = 4;
const DELETE_TIMEOUT_MS = 45_000;

export type ScriptReviewReportCleanupFailure = Readonly<{
  cause: unknown;
  code: 'REPORT_DELETE_FAILED' | 'REPORT_DELETE_UNCONFIRMED';
}>;

/** The decision for one delivery of a package's report cleanup message. */
export type ScriptReviewReportCleanupResult =
  | Readonly<{ status: 'completed' }>
  | Readonly<{ status: 'continue' }>
  | Readonly<{ status: 'retryable'; failure: ScriptReviewReportCleanupFailure }>;

/** The cleanup operation the report cleanup Queue lane runs for one package. */
export type ScriptReviewReportCleanupService = Readonly<{
  runCleanup(packageRecordId: string): Promise<ScriptReviewReportCleanupResult>;
}>;

/** A report object kept because it is not the object its attempt recorded. */
export type ScriptReviewReportCleanupBlocked = (
  error: ScriptReviewReportIntegrityError,
  item: ScriptReviewReportCleanupItem,
) => void;

/**
 * Deletes the report objects an unpublished package's deletion left in the
 * ledger. A missing object is already deleted; an object that is not the
 * recorded one is kept and its row settles blocked. Transient failures use
 * Queue retries. A failed ledger write throws after the other items settle.
 */
export function createScriptReviewReportCleanup<Transaction>(options: Readonly<{
  persistence: ScriptReviewReportCleanupPersistence<Transaction>;
  store: ScriptReviewReportEraser;
  runTransaction: <Result>(operation: (transaction: Transaction) => Promise<Result>) => Promise<Result>;
  onBlocked: ScriptReviewReportCleanupBlocked;
}>): ScriptReviewReportCleanupService {
  async function cleanItem(item: ScriptReviewReportCleanupItem): Promise<ScriptReviewReportCleanupFailure | null> {
    try {
      await deleteScriptReviewReport(options.store, {
        packageRecordId: item.packageRecordId,
        attemptId: item.attemptId,
        submissionId: item.submissionId,
        report: item.report,
        signal: AbortSignal.timeout(DELETE_TIMEOUT_MS),
      });
    } catch (cause) {
      if (cause instanceof ScriptReviewReportIntegrityError) {
        const blocked = await options.runTransaction((transaction) => options.persistence.recordBlocked(transaction, {
          attemptId: item.attemptId,
          failureCode: 'REPORT_IDENTITY_CONFLICT',
        }));
        if (blocked) options.onBlocked(cause, item);
        return null;
      }
      const code = cause instanceof ScriptReviewReportDeleteUnconfirmedError
        ? 'REPORT_DELETE_UNCONFIRMED'
        : 'REPORT_DELETE_FAILED';
      const pending = await options.runTransaction((transaction) => options.persistence.recordFailure(transaction, {
        attemptId: item.attemptId,
        failureCode: code,
      }));
      return pending ? { cause, code } : null;
    }
    // A duplicate delivery may have settled the row already; the object is gone either way.
    await options.runTransaction((transaction) => options.persistence.recordDeleted(transaction, item.attemptId));
    return null;
  }

  return Object.freeze({
    async runCleanup(packageRecordId: string): Promise<ScriptReviewReportCleanupResult> {
      const pending = await options.runTransaction((transaction) => options.persistence.readPendingReports(transaction, {
        packageRecordId,
        limit: SCRIPT_REVIEW_REPORT_CLEANUP_BATCH,
      }));
      const settled = await Promise.allSettled(pending.items.map(cleanItem));
      const unsettled = settled.find((outcome) => outcome.status === 'rejected');
      if (unsettled) throw unsettled.reason;
      for (const outcome of settled) {
        if (outcome.status === 'fulfilled' && outcome.value !== null) {
          return { status: 'retryable', failure: outcome.value };
        }
      }
      return { status: pending.hasMore ? 'continue' : 'completed' };
    },
  });
}
