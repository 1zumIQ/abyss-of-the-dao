import 'server-only';

import { getAgentByName } from 'agents';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import { createWorkshopPublicationReconciliationService } from '@daoyuan/publication/server/workflow-reconciliation';
import { registryPublicationHandoff } from '@daoyuan/registry/server/publication/handoff';
import { createScriptReviewExecutionRecovery } from '@daoyuan/script-review/server/execution-recovery';
import { createWorkshopValidationReconciler } from '@daoyuan/validation/server/workflow-start';
import {
  failPendingWikiGenerationLane,
  readUnsettledWikiGenerationLanes,
  type WikiGenerationUnsettledLane,
} from '@daoyuan/wiki-authoring/server/generation-runs';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import { withWorkshopDb } from '@/platform/database';
import { startCommittedPublicationWorkflow } from '@/platform/publication/workflow-start';
import { startWorkshopScriptReview } from '@/platform/script-review/workflow-start';
import { startWorkshopValidation } from '@/platform/validation/workflow-start';

import {
  readWorkshopWorkflowStatus,
  workshopWorkflowInstanceId,
  type WorkshopWorkflowExecution,
} from './workflow-start';
import { logWikiGenerationLaneReconciliation } from './wiki-generation-lane-record';
import { wikiGenerationLaneAgentName, wikiGenerationLaneInstanceId } from './workflow-instance-id';
import { reportPassBudgetEnded, scheduledWorkflowSubsystem, untilPassBudgetEnds } from './scheduled-pass-budget';

type UnsettledWork = WorkshopWorkflowExecution & Readonly<{
  canRecoverUnknown: boolean;
}>;

/** The owning capability's operations on one unsettled execution. */
type ExecutionOperations<Work> = Readonly<{
  /** Settles work its capability decides before the Workflow status; true skips the status read. */
  settleBeforeStatus?: (work: Work) => Promise<boolean>;
  settleTerminal: (work: Work) => Promise<unknown>;
  recoverUnknown: (work: Work) => Promise<void>;
}>;

/**
 * Settles each listed execution in order. After the pass budget ends no step
 * starts and the status read stops waiting; the stopped step rejects with the
 * budget's reason, and the next pass takes that item and the rest.
 */
async function reconcileExecutions<Work extends UnsettledWork>(
  bindings: CloudflareEnv,
  budget: AbortSignal,
  workItems: readonly Work[],
  { settleBeforeStatus, settleTerminal, recoverUnknown }: ExecutionOperations<Work>,
): Promise<void> {
  for (const [index, work] of workItems.entries()) {
    const instanceId = workshopWorkflowInstanceId(work);
    try {
      budget.throwIfAborted();
      if (await settleBeforeStatus?.(work)) continue;
      // A missing instance may return unknown or throw. Only its owner can
      // decide when that permits redrive or settlement.
      const status = await untilPassBudgetEnds(
        budget,
        () => readWorkshopWorkflowStatus(work.kind, instanceId, bindings),
      ).catch((error: unknown) => {
        if (!work.canRecoverUnknown) throw error;
        return 'unknown';
      });
      // Neither a settlement nor a start begins after the budget.
      budget.throwIfAborted();
      if (status === 'complete' || status === 'errored' || status === 'terminated') {
        await settleTerminal(work);
      } else if (status === 'unknown' && work.canRecoverUnknown) {
        await recoverUnknown(work);
      }
    } catch (error) {
      if (budget.aborted && error === budget.reason) {
        reportPassBudgetEnded(work.kind, workItems.length - index);
        return;
      }
      reportWorkshopFailure(error, {
        boundary: 'scheduled',
        subsystem: scheduledWorkflowSubsystem(work.kind),
        operation: 'reconcile_workflow_execution',
        executionId: instanceId,
        retryable: true,
      });
    }
  }
}

/**
 * Redrive committed starts and settle terminal instances with no business
 * result. Each family fails alone; none starts a step after `budget`.
 */
export async function reconcileWorkshopWorkflows(
  workerEnv: CloudflareEnv,
  budget: AbortSignal,
): Promise<void> {
  const environment = workerEnv.DAOYUAN_ENVIRONMENT;
  if (environment !== 'preview' && environment !== 'production') {
    throw new Error('Workshop Workflow reconciliation is disabled outside deployed environments');
  }
  const envConfig = { DAOYUAN_ENVIRONMENT: environment };
  const runTransaction = <Result>(
    operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
  ) => withWorkshopDb((database) => database.transaction(operation), envConfig);
  const publication = createWorkshopPublicationReconciliationService(
    environment,
    runTransaction,
    registryPublicationHandoff,
  );
  const validation = createWorkshopValidationReconciler({
    runDatabaseOperation: withWorkshopDb,
    environment: envConfig,
  });
  const scriptReview = createScriptReviewExecutionRecovery({ runTransaction });
  const releaseScriptReview = async (attemptId: string) => {
    const agent = await getAgentByName(workerEnv.WORKSHOP_SCRIPT_REVIEW_AGENT, attemptId);
    await agent.releaseReview();
  };
  const settleWikiLane = async (
    work: WikiGenerationUnsettledLane, reason: 'interrupted' | 'not_started', inactiveSince?: Date,
  ) => {
    const settled = await withWorkshopDb((database) => failPendingWikiGenerationLane(database, {
      runId: work.runId, lane: work.lane, reason, inactiveSince,
    }), envConfig);
    if (settled) {
      const agent = workerEnv.WORKSHOP_WIKI_SUMMARY_AGENT.getByName(wikiGenerationLaneAgentName(work));
      const executionId = wikiGenerationLaneInstanceId(work);
      // A lane whose Workflow ended without reporting its usage, as after termination, is reported once here,
      // before its Agent's storage goes; the Agent answers only the first reporter.
      const usage = await agent.claimUsageReport('reconciliation').catch((error: unknown) => {
        reportWorkshopFailure(error, {
          level: 'warning',
          boundary: 'scheduled',
          subsystem: scheduledWorkflowSubsystem('wiki_generation'),
          operation: 'reconcile_workflow_execution',
          executionId,
          errorProjection: { kind: 'WikiGenerationLaneError', phase: 'model_usage' },
        });
        return null;
      });
      if (usage !== null) logWikiGenerationLaneReconciliation({ executionId, runId: work.runId, lane: work.lane, reason, usage });
      await agent.releaseGeneration();
    }
  };
  const reconcilers = [
    ['publication', async () => {
      await reconcileExecutions(
        workerEnv,
        budget,
        (await publication.listUnsettled())
          .map((work) => ({ ...work, kind: 'publication' as const, canRecoverUnknown: work.attemptStatus === 'pending' })),
        {
          settleTerminal: (work) => publication.settleTerminal(work),
          recoverUnknown: (work) => startCommittedPublicationWorkflow(work, envConfig, workerEnv),
        },
      );
    }],
    ['validation', async () => {
      await reconcileExecutions(
        workerEnv,
        budget,
        (await validation.listUnsettled())
          .map((work) => ({ ...work, kind: 'validation' as const, canRecoverUnknown: work.status === 'queued' })),
        {
          settleBeforeStatus: (work) => validation.settleExpired(work),
          settleTerminal: (work) => validation.settleTerminal(work, 'workflow_terminal'),
          recoverUnknown: (work) => startWorkshopValidation(work.validationRunId, envConfig, workerEnv),
        },
      );
    }],
    ['script_review', async () => {
      await reconcileExecutions(
        workerEnv,
        budget,
        (await scriptReview.listUnsettledRuns())
          .map((work) => ({ ...work, kind: 'script_review' as const, canRecoverUnknown: work.status === 'pending' })),
        {
          settleBeforeStatus: async (work) => {
            const expired = await scriptReview.settleExpired(work);
            if (expired === false) return false;
            if (expired.settled) await releaseScriptReview(work.attemptId);
            return true;
          },
          settleTerminal: async (work) => {
            if (await scriptReview.settleAbandonedRun(work)) await releaseScriptReview(work.attemptId);
          },
          recoverUnknown: (work) => startWorkshopScriptReview(work.attemptId, envConfig, workerEnv),
        },
      );
    }],
    ['wiki_generation', async () => {
      const lanes = await withWorkshopDb(readUnsettledWikiGenerationLanes, envConfig);
      await reconcileExecutions(
        workerEnv,
        budget,
        lanes.map((lane) => ({ ...lane, kind: 'wiki_generation' as const, canRecoverUnknown: lane.inactiveSince !== undefined })),
        {
          settleTerminal: (lane) => settleWikiLane(lane, 'interrupted'),
          recoverUnknown: (lane) => settleWikiLane(lane, 'not_started', lane.inactiveSince),
        },
      );
    }],
  ] as const;
  await Promise.all(reconcilers.map(async ([family, reconcile]) => {
    try {
      await reconcile();
    } catch (error) {
      reportWorkshopFailure(error, {
        boundary: 'scheduled',
        subsystem: scheduledWorkflowSubsystem(family),
        operation: 'list_unsettled_workflow_executions',
        retryable: true,
      });
    }
  }));
}
