import 'server-only';

import { eq, inArray, sql } from 'drizzle-orm';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopScriptReviewAttempts as attempts } from '@daoyuan/database/workshop/schema';
import {
  SCRIPT_REVIEW_EXECUTION_DEADLINE_MS,
  scriptReviewAttemptSettled,
  scriptReviewWorkflowRunId,
  type ScriptReviewAttemptStatus,
} from '@daoyuan/script-review/domain/attempt';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep, withLent } from '@daoyuan/effect-kit/ports';

import { createDrizzleScriptReviewAttemptPersistence } from './drizzle-persistence';

const RECOVERY_BATCH_SIZE = 32;

/** An attempt with no outcome yet, whether or not its Workflow exists. */
export type ScriptReviewUnsettledRun = Readonly<{
  attemptId: string;
  status: 'pending' | 'running';
  /** When the run started; `null` while it is still pending. */
  startedAt: Date | null;
  /** When the attempt was admitted. */
  createdAt: Date;
}>;

/** `false` before the run's deadline; past it, whether this call settled the attempt. */
export type ScriptReviewExpiredSettlement = false | Readonly<{ settled: boolean }>;

/**
 * Ends attempts whose Workflow run finished without settling them, which the
 * run can only do by failing before its start step or exhausting its start or
 * settle retries. The caller establishes that the run has finished; the attempt
 * then fails retryably, so an administrator can retry it. An unsettled `running`
 * attempt has no failed stage of its own, and only settlement can have failed.
 * An attempt past its execution deadline is settled the same way before its
 * Workflow status is read, because its instance may be gone and could never
 * report a terminal status. The row records no stage, so a running one is
 * reported at `report` as well.
 */
export function createScriptReviewExecutionRecovery(options: Readonly<{
  runTransaction: <Result>(operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>) => Promise<Result>;
}>) {
  const persistence = createDrizzleScriptReviewAttemptPersistence();

  /**
   * Locks the attempt and reads its current state, with whether that state's
   * deadline has passed by the database clock that stamped its times: a run
   * may have started or settled since it was listed.
   */
  const lockCurrent = Effect.fn('script-review.lock-current')(function* (transaction: WorkshopDatabaseTransaction, attemptId: string) {
    const [current] = yield* portStep(() => transaction.select({
      status: attempts.status,
      expired: sql<boolean>`coalesce(${attempts.startedAt}, ${attempts.createdAt})
        + ${SCRIPT_REVIEW_EXECUTION_DEADLINE_MS}::double precision * interval '1 millisecond'
        <= statement_timestamp()`,
    }).from(attempts).where(eq(attempts.attemptId, attemptId)).for('update'));
    return current === undefined
      ? undefined
      : { status: current.status as ScriptReviewAttemptStatus, expired: current.expired };
  });

  /** Fails the locked attempt as abandoned at the stage its current state reached. */
  const settleAbandoned = Effect.fn('script-review.settle-abandoned')(function* (
    transaction: WorkshopDatabaseTransaction,
    attemptId: string,
    status: ScriptReviewAttemptStatus,
  ): Effect.fn.Return<boolean, unknown> {
    const settled = yield* portStep(() => persistence.settleAttempt(transaction, {
      attemptId,
      workflowRunId: scriptReviewWorkflowRunId(attemptId),
      status: 'failed',
      failure: {
        code: 'SCRIPT_REVIEW_EXECUTION_ABANDONED',
        stage: status === 'pending' ? 'dispatch' : 'report',
        retryable: true,
        safeMessage: 'The analysis stopped before recording a result. An administrator can retry it.',
      },
      report: null,
    }));
    return settled.ok;
  });

  function inTransaction<A>(operation: (transaction: WorkshopDatabaseTransaction) => Effect.Effect<A, unknown>) {
    return withLent((use) => options.runTransaction(use), operation);
  }

  const recovery = Object.freeze({
    /** A random batch: runs still active stay unsettled, and must not keep finished ones from being checked. */
    listUnsettledRuns: (): Promise<readonly ScriptReviewUnsettledRun[]> => runPromise(inTransaction((transaction) => Effect.gen(function* () {
      const rows = yield* portStep(() => transaction.select({
        attemptId: attempts.attemptId,
        status: attempts.status,
        startedAt: attempts.startedAt,
        createdAt: attempts.createdAt,
      }).from(attempts).where(inArray(attempts.status, ['pending', 'running']))
        .orderBy(sql`random()`).limit(RECOVERY_BATCH_SIZE));
      return rows.map(({ attemptId, status, startedAt, createdAt }) => ({
        attemptId,
        status: status as ScriptReviewUnsettledRun['status'],
        startedAt,
        createdAt,
      }));
    }))),
    /** Whether this call settled the attempt; a run that settled first or left with its package keeps its state. */
    settleAbandonedRun: (run: ScriptReviewUnsettledRun): Promise<boolean> => runPromise(inTransaction((transaction) => Effect.gen(function* () {
      const current = yield* lockCurrent(transaction, run.attemptId);
      if (current === undefined || scriptReviewAttemptSettled(current.status)) return false;
      return yield* settleAbandoned(transaction, run.attemptId, current.status);
    }))),
    /**
     * A run past its deadline, counted from its start or, unstarted, from its
     * admission, settles as abandoned whatever its Workflow reports. The listed
     * state only screens the run: the locked row's current state must be past
     * its own deadline, so a run that started since it was listed keeps running.
     */
    settleExpired(run: ScriptReviewUnsettledRun): Promise<ScriptReviewExpiredSettlement> {
      const deadline = (run.startedAt ?? run.createdAt).getTime() + SCRIPT_REVIEW_EXECUTION_DEADLINE_MS;
      if (deadline > Date.now()) return Promise.resolve(false);
      return runPromise(inTransaction((transaction) => Effect.gen(function* (): Effect.fn.Return<ScriptReviewExpiredSettlement, unknown> {
        const current = yield* lockCurrent(transaction, run.attemptId);
        if (current === undefined || scriptReviewAttemptSettled(current.status)) return { settled: false };
        if (!current.expired) return false;
        return { settled: yield* settleAbandoned(transaction, run.attemptId, current.status) };
      })));
    },
  });
  return recovery;
}
