import 'server-only';

import * as Data from 'effect/Data';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';

import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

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
const DELETE_TIMEOUT = Duration.seconds(45);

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

/** A report object's delete did not settle within its deadline; it was aborted and the Queue retries it. */
class ScriptReviewReportDeleteTimedOut extends Data.TaggedError('ScriptReviewReportDeleteTimedOut') {}

/**
 * Deletes one report object within its deadline. The deadline aborts the
 * store's requests and does not wait for them to settle.
 */
const deleteReport = Effect.fn('script-review.report-cleanup.delete')(function* (
  store: ScriptReviewReportEraser,
  item: ScriptReviewReportCleanupItem,
) {
  yield* Effect.tryPromise({
    try: (signal) => deleteScriptReviewReport(store, {
      packageRecordId: item.packageRecordId,
      attemptId: item.attemptId,
      submissionId: item.submissionId,
      report: item.report,
      signal,
    }),
    // The store's failures keep their identity: the cleanup classifies them by class and reports them as raised.
    catch: (cause) => cause,
  }).pipe(Effect.timeoutOrElse({
    duration: DELETE_TIMEOUT,
    orElse: () => Effect.fail(new ScriptReviewReportDeleteTimedOut()),
  }));
});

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
  /** The clock for each delete's deadline; tests pass a virtual one. */
  runner?: EffectRunner;
}>): ScriptReviewReportCleanupService {
  const runner = options.runner ?? liveRunner;

  async function cleanItem(item: ScriptReviewReportCleanupItem): Promise<ScriptReviewReportCleanupFailure | null> {
    try {
      await runPromise(deleteReport(options.store, item), { runner });
    } catch (cause) {
      if (cause instanceof ScriptReviewReportIntegrityError) {
        const blocked = await options.runTransaction((transaction) => options.persistence.recordBlocked(transaction, {
          attemptId: item.attemptId,
          failureCode: 'REPORT_IDENTITY_CONFLICT',
        }));
        if (blocked) options.onBlocked(cause, item);
        return null;
      }
      // A delete that outlived its deadline failed like any other transient delete.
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
