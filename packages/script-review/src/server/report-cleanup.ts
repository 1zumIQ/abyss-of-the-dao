import 'server-only';

import * as Data from 'effect/Data';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';

import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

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
  // The store's failures keep their identity: the cleanup classifies them by class and reports them as raised.
  yield* deleteScriptReviewReport(store, {
    packageRecordId: item.packageRecordId,
    attemptId: item.attemptId,
    submissionId: item.submissionId,
    report: item.report,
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

  const cleanItem = Effect.fn('script-review.clean-item')(function* (item: ScriptReviewReportCleanupItem): Effect.fn.Return<ScriptReviewReportCleanupFailure | null, unknown> {
    // The delete runs on the injected runner, whose clock its deadline reads.
    const deleted = yield* Effect.result(portStep((signal) => runPromise(deleteReport(options.store, item), { runner, signal })));
    if (Result.isFailure(deleted)) {
      const cause = deleted.failure;
      if (cause instanceof ScriptReviewReportIntegrityError) {
        const blocked = yield* portStep(() => options.runTransaction((transaction) => options.persistence.recordBlocked(transaction, {
          attemptId: item.attemptId,
          failureCode: 'REPORT_IDENTITY_CONFLICT',
        })));
        if (blocked) options.onBlocked(cause, item);
        return null;
      }
      // A delete that outlived its deadline failed like any other transient delete.
      const code = cause instanceof ScriptReviewReportDeleteUnconfirmedError
        ? 'REPORT_DELETE_UNCONFIRMED'
        : 'REPORT_DELETE_FAILED';
      const pending = yield* portStep(() => options.runTransaction((transaction) => options.persistence.recordFailure(transaction, {
        attemptId: item.attemptId,
        failureCode: code,
      })));
      return pending ? { cause, code } : null;
    }
    // A duplicate delivery may have settled the row already; the object is gone either way.
    yield* portStep(() => options.runTransaction((transaction) => options.persistence.recordDeleted(transaction, item.attemptId)));
    return null;
  });

  const runCleanup = Effect.fn('script-review.report-cleanup.run')(function* (packageRecordId: string): Effect.fn.Return<ScriptReviewReportCleanupResult, unknown> {
    const pending = yield* portStep(() => options.runTransaction((transaction) => options.persistence.readPendingReports(transaction, {
      packageRecordId,
      limit: SCRIPT_REVIEW_REPORT_CLEANUP_BATCH,
    })));
    // Every item settles before a failed ledger write fails the run.
    const settled = yield* Effect.forEach(
      pending.items,
      (item) => Effect.result(cleanItem(item).pipe(Effect.catchDefect(Effect.fail))),
      { concurrency: 'unbounded' },
    );
    const unsettled = settled.find(Result.isFailure);
    if (unsettled) return yield* Effect.fail(unsettled.failure);
    for (const outcome of settled) {
      if (Result.isSuccess(outcome) && outcome.success !== null) {
        return { status: 'retryable', failure: outcome.success };
      }
    }
    return { status: pending.hasMore ? 'continue' : 'completed' };
  });

  return Object.freeze({ runCleanup: promiseFunction(runCleanup) });
}
