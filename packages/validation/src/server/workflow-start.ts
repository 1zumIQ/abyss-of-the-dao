import 'server-only';

import { and, asc, eq, gt, inArray, lte, sql } from 'drizzle-orm';

import type { WorkshopDatabaseExecutor } from '@daoyuan/database/workshop/contract';
import { workshopValidationRuns, workshopValidationSnapshots } from '@daoyuan/database/workshop/schema';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  assertValidationSnapshotIdentityMatchesRow,
  decodeValidationSnapshotIdentity,
  encodeValidationExecutionReport,
  validationSnapshotIdentitySelection,
} from './canonical';

export type UnsettledValidationRun = Readonly<{
  validationRunId: string;
  status: 'queued' | 'running';
  deadlineAt: Date;
}>;

export type ValidationTerminalReason = 'deadline' | 'workflow_terminal';

/** Read only the pending start fence; provider creation runs after this read. */
export function isValidationWorkflowStartPending(
  runDatabaseOperation: WorkshopDatabaseExecutor,
  validationRunId: string,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Promise<boolean> {
  return runDatabaseOperation((database) => runPromise(Effect.gen(function* () {
    const [pending] = yield* awaitPort(database.select({
      validationRunId: workshopValidationRuns.validationRunId,
    }).from(workshopValidationRuns).where(and(
      eq(workshopValidationRuns.validationRunId, validationRunId),
      eq(workshopValidationRuns.status, 'queued'),
      gt(workshopValidationRuns.deadlineAt, sql`statement_timestamp()`),
    )).limit(1));
    return pending !== undefined;
  })), environment);
}

export function createWorkshopValidationReconciler({
  runDatabaseOperation,
  environment = process.env,
  now = Date.now,
}: Readonly<{
  runDatabaseOperation: WorkshopDatabaseExecutor;
  environment?: Readonly<Record<string, string | undefined>>;
  /** The wall clock in milliseconds that decides whether a run's deadline has passed. */
  now?: () => number;
}>) {
  const reconciler = Object.freeze({
    listUnsettled(): Promise<readonly UnsettledValidationRun[]> {
      return runDatabaseOperation((database) => runPromise(Effect.gen(function* () {
        const rows = yield* awaitPort(database.select({
          validationRunId: workshopValidationRuns.validationRunId,
          status: workshopValidationRuns.status,
          deadlineAt: workshopValidationRuns.deadlineAt,
        }).from(workshopValidationRuns).where(inArray(
          workshopValidationRuns.status, ['queued', 'running'],
        )).orderBy(asc(workshopValidationRuns.deadlineAt), asc(workshopValidationRuns.validationRunId)));
        return rows.flatMap((row) => row.status === 'queued' || row.status === 'running'
          ? [{ ...row, status: row.status }]
          : []);
      })), environment);
    },

    settleTerminal(run: UnsettledValidationRun, reason: ValidationTerminalReason): Promise<boolean> {
      const current = and(
        eq(workshopValidationRuns.validationRunId, run.validationRunId),
        eq(workshopValidationRuns.status, run.status),
        reason === 'deadline' ? lte(workshopValidationRuns.deadlineAt, sql`statement_timestamp()`) : undefined,
      );
      return runDatabaseOperation((database) => database.transaction((transaction) => runPromise(Effect.gen(function* () {
        const [row] = yield* awaitPort(transaction.select({
          ...validationSnapshotIdentitySelection,
          snapshotId: workshopValidationRuns.snapshotId,
          rulesetVersion: workshopValidationRuns.rulesetVersion,
          snapshotHash: workshopValidationSnapshots.snapshotHash,
          packageRecordId: workshopValidationSnapshots.packageRecordId,
          workItemId: workshopValidationSnapshots.workItemId,
          draftId: workshopValidationSnapshots.draftId,
          revision: workshopValidationSnapshots.revision,
          sourceDraftHash: workshopValidationSnapshots.sourceDraftHash,
        }).from(workshopValidationRuns).innerJoin(
          workshopValidationSnapshots,
          eq(workshopValidationSnapshots.snapshotId, workshopValidationRuns.snapshotId),
        ).where(current));
        if (!row) return false;

        const identity = decodeValidationSnapshotIdentity(row);
        assertValidationSnapshotIdentityMatchesRow(identity, row);
        const failure = run.status === 'queued'
          ? {
              code: 'workflow_start_failed' as const,
              message: reason === 'deadline'
                ? 'Validation Workflow did not start before the deadline'
                : 'Validation Workflow stopped before starting validation',
              retryable: true,
            }
          : reason === 'deadline'
            ? {
                code: 'rule_execution_timed_out' as const,
                message: 'The validation execution deadline was exceeded',
                retryable: false,
              }
            : {
                code: 'rule_execution_failed' as const,
                message: 'Validation Workflow stopped without recording a result',
                retryable: false,
              };
        const report = encodeValidationExecutionReport({
          validationRunId: run.validationRunId,
          snapshotId: row.snapshotId,
          draftId: identity.draftId,
          revision: identity.revision,
          sourceDraftHash: identity.sourceDraftHash,
          snapshotHash: row.snapshotHash,
          catalogHash: identity.catalogHash,
          rulesetVersion: row.rulesetVersion,
          status: 'failed',
          failure,
        });
        const [settled] = yield* awaitPort(transaction.update(workshopValidationRuns).set({
          status: 'failed',
          reportEnvelope: report.envelope,
          reportHash: report.reportHash,
          completedAt: sql`statement_timestamp()`,
          updatedAt: sql`statement_timestamp()`,
        }).where(current).returning({ validationRunId: workshopValidationRuns.validationRunId }));
        return settled !== undefined;
      }))), environment);
    },

    /**
     * A run past its deadline settles as such before its Workflow status is
     * read, whatever that status is. Returns whether the deadline decided the
     * run; the settlement itself still requires the database deadline.
     */
    settleExpired(run: UnsettledValidationRun): Promise<boolean> {
      return runPromise(Effect.gen(function* () {
        if (run.deadlineAt.getTime() > now()) return false;
        yield* awaitPort(reconciler.settleTerminal(run, 'deadline'));
        return true;
      }));
    },
  });
  return reconciler;
}
