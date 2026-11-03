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

/** Report objects deleted per delivery; more due rows continue in a fresh delivery. */
export const SCRIPT_REVIEW_REPORT_CLEANUP_BATCH = 4;
const DELETE_TIMEOUT_MS = 45_000;
const RETRY_BASE_MS = 60_000;
const RETRY_CAP_MS = 60 * 60_000;

export type ScriptReviewReportCleanupFailure = Readonly<{
  cause: unknown;
  code: 'REPORT_DELETE_FAILED' | 'REPORT_DELETE_UNCONFIRMED';
  failureCount: number;
}>;

/** The decision for one delivery of a package's report cleanup message. */
export type ScriptReviewReportCleanupResult =
  | Readonly<{ status: 'completed' }>
  | Readonly<{ status: 'continue' }>
  | Readonly<{ status: 'not_due'; retryAt: Date }>
  | Readonly<{ status: 'retryable'; retryAt: Date; failure: ScriptReviewReportCleanupFailure }>;

/** The cleanup operation the report cleanup Queue lane runs for one package. */
export type ScriptReviewReportCleanupService = Readonly<{
  runCleanup(packageRecordId: string): Promise<ScriptReviewReportCleanupResult>;
}>;

/** A report object kept because it is not the object its attempt recorded. */
export type ScriptReviewReportCleanupBlocked = (
  error: ScriptReviewReportIntegrityError,
  item: ScriptReviewReportCleanupItem,
) => void;

type ItemOutcome =
  | Readonly<{ kind: 'settled' }>
  | Readonly<{ kind: 'retry'; retryAt: Date; failure: ScriptReviewReportCleanupFailure }>;

function retryDelay(failureCount: number): number {
  return Math.min(RETRY_BASE_MS * 2 ** (failureCount - 1), RETRY_CAP_MS);
}

/**
 * Deletes the report objects an unpublished package's deletion left in the
 * ledger. A missing object is already deleted; an object that is not the
 * recorded one is kept and its row settles blocked; other failures back off
 * on the row. Ledger writes that fail throw, so the delivery retries soon and
 * repeats only idempotent deletes.
 */
export function createScriptReviewReportCleanup<Transaction>(options: Readonly<{
  persistence: ScriptReviewReportCleanupPersistence<Transaction>;
  store: ScriptReviewReportEraser;
  runTransaction: <Result>(operation: (transaction: Transaction) => Promise<Result>) => Promise<Result>;
  onBlocked: ScriptReviewReportCleanupBlocked;
  now?: () => Date;
}>): ScriptReviewReportCleanupService {
  const now = options.now ?? (() => new Date());

  async function cleanItem(item: ScriptReviewReportCleanupItem): Promise<ItemOutcome> {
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
          expectedFailureCount: item.failureCount,
          failureCode: 'REPORT_IDENTITY_CONFLICT',
        }));
        if (blocked) options.onBlocked(cause, item);
        return { kind: 'settled' };
      }
      const failureCount = item.failureCount + 1;
      const retryAt = new Date(now().getTime() + retryDelay(failureCount));
      const code = cause instanceof ScriptReviewReportDeleteUnconfirmedError
        ? 'REPORT_DELETE_UNCONFIRMED'
        : 'REPORT_DELETE_FAILED';
      await options.runTransaction((transaction) => options.persistence.recordFailure(transaction, {
        attemptId: item.attemptId,
        expectedFailureCount: item.failureCount,
        failureCode: code,
        nextAttemptAt: retryAt,
      }));
      return { kind: 'retry', retryAt, failure: { cause, code, failureCount } };
    }
    // A duplicate delivery may have settled the row already; the object is gone either way.
    await options.runTransaction((transaction) => options.persistence.recordDeleted(transaction, item.attemptId));
    return { kind: 'settled' };
  }

  return Object.freeze({
    async runCleanup(packageRecordId: string): Promise<ScriptReviewReportCleanupResult> {
      const due = await options.runTransaction((transaction) => options.persistence.readDueReports(transaction, {
        packageRecordId,
        now: now(),
        limit: SCRIPT_REVIEW_REPORT_CLEANUP_BATCH,
      }));
      if (due.items.length > 0) {
        const settled = await Promise.allSettled(due.items.map(cleanItem));
        const unsettled = settled.find((outcome) => outcome.status === 'rejected');
        if (unsettled) throw unsettled.reason;
        const retries = settled.flatMap((outcome) => (
          outcome.status === 'fulfilled' && outcome.value.kind === 'retry' ? [outcome.value] : []
        ));
        if (retries.length > 0) {
          const earliest = retries.reduce((first, retry) => (retry.retryAt < first.retryAt ? retry : first));
          return { status: 'retryable', retryAt: earliest.retryAt, failure: earliest.failure };
        }
        if (due.hasMoreDue) return { status: 'continue' };
      }
      return due.nextAttemptAt === null
        ? { status: 'completed' }
        : { status: 'not_due', retryAt: due.nextAttemptAt };
    },
  });
}
