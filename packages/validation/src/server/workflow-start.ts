import 'server-only';

import { and, asc, eq, gt, inArray, isNull, lte, sql } from 'drizzle-orm';

import type { WorkshopDatabaseExecutor } from '@daoyuan/database/workshop/contract';
import { workshopValidationRuns, workshopValidationSnapshots } from '@daoyuan/database/workshop/schema';

import {
  assertValidationSnapshotIdentityMatchesRow,
  decodeValidationSnapshotIdentity,
  encodeValidationExecutionReport,
  validationSnapshotIdentitySelection,
} from './canonical';

export type UnsettledValidationRun = Readonly<{
  validationRunId: string;
  status: 'queued' | 'running';
  workflowRunId: string | null;
  deadlineAt: Date;
}>;

export type ValidationTerminalReason = 'deadline' | 'workflow_terminal';

/** Read only the pending start fence; provider creation runs after this read. */
export function isValidationWorkflowStartPending(
  runDatabaseOperation: WorkshopDatabaseExecutor,
  validationRunId: string,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Promise<boolean> {
  return runDatabaseOperation(async (database) => {
    const [pending] = await database.select({
      validationRunId: workshopValidationRuns.validationRunId,
    }).from(workshopValidationRuns).where(and(
      eq(workshopValidationRuns.validationRunId, validationRunId),
      eq(workshopValidationRuns.status, 'queued'),
      gt(workshopValidationRuns.deadlineAt, sql`statement_timestamp()`),
    )).limit(1);
    return pending !== undefined;
  }, environment);
}

export function createWorkshopValidationReconciler({
  runDatabaseOperation,
  environment = process.env,
}: Readonly<{
  runDatabaseOperation: WorkshopDatabaseExecutor;
  environment?: Readonly<Record<string, string | undefined>>;
}>) {
  const reconciler = Object.freeze({
    listUnsettled(): Promise<readonly UnsettledValidationRun[]> {
      return runDatabaseOperation(async (database) => {
        const rows = await database.select({
          validationRunId: workshopValidationRuns.validationRunId,
          status: workshopValidationRuns.status,
          workflowRunId: workshopValidationRuns.workflowRunId,
          deadlineAt: workshopValidationRuns.deadlineAt,
        }).from(workshopValidationRuns).where(inArray(
          workshopValidationRuns.status, ['queued', 'running'],
        )).orderBy(asc(workshopValidationRuns.deadlineAt), asc(workshopValidationRuns.validationRunId));
        return rows.flatMap((row) => row.status === 'queued' || row.status === 'running'
          ? [{ ...row, status: row.status }]
          : []);
      }, environment);
    },

    settleTerminal(run: UnsettledValidationRun, reason: ValidationTerminalReason): Promise<boolean> {
      const current = and(
        eq(workshopValidationRuns.validationRunId, run.validationRunId),
        eq(workshopValidationRuns.status, run.status),
        run.workflowRunId === null
          ? isNull(workshopValidationRuns.workflowRunId)
          : eq(workshopValidationRuns.workflowRunId, run.workflowRunId),
        reason === 'deadline' ? lte(workshopValidationRuns.deadlineAt, sql`statement_timestamp()`) : undefined,
      );
      return runDatabaseOperation((database) => database.transaction(async (transaction) => {
        const [row] = await transaction.select({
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
        ).where(current);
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
        const [settled] = await transaction.update(workshopValidationRuns).set({
          status: 'failed',
          reportEnvelope: report.envelope,
          reportHash: report.reportHash,
          completedAt: sql`statement_timestamp()`,
          updatedAt: sql`statement_timestamp()`,
        }).where(current).returning({ validationRunId: workshopValidationRuns.validationRunId });
        return settled !== undefined;
      }), environment);
    },

    /**
     * A run past its deadline settles as such before its Workflow status is
     * read, whatever that status is. Returns whether the deadline decided the
     * run; the settlement itself still requires the database deadline.
     */
    async settleExpired(run: UnsettledValidationRun): Promise<boolean> {
      if (run.deadlineAt.getTime() > Date.now()) return false;
      await reconciler.settleTerminal(run, 'deadline');
      return true;
    },
  });
  return reconciler;
}
