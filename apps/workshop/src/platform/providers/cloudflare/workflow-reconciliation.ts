import 'server-only';

import { getAgentByName } from 'agents';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import { createWorkshopPublicationReconciliationService } from '@daoyuan/publication/server/workflow-reconciliation';
import { createScriptReviewExecutionRecovery } from '@daoyuan/script-review/server/execution-recovery';
import { createWorkshopValidationReconciler } from '@daoyuan/validation/server/workflow-start';
import { reconcileWikiGenerationLanes } from '@daoyuan/wiki-authoring/agent/generation';
import {
  failPendingWikiGenerationLane,
  readUnsettledWikiGenerationLanes,
} from '@daoyuan/wiki-authoring/server/generation-runs';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import { withWorkshopDb } from '@/platform/database';
import { startCommittedPublicationWorkflow } from '@/platform/publication/workflow-start';
import { startWorkshopScriptReview } from '@/platform/script-review/workflow-start';
import { startWorkshopValidation } from '@/platform/validation/workflow-start';

import {
  readWorkshopWorkflowStatus,
  workshopWorkflowInstanceId,
  type WorkshopWorkflowStart,
} from './workflow-start';
import { wikiGenerationLaneInstanceId } from './workflow-instance-id';

type UnsettledWork = WorkshopWorkflowStart & Readonly<{
  pending: boolean;
}>;

/** The owning capability's operations on one unsettled execution. */
type ExecutionOperations<Work> = Readonly<{
  /** Settles work its capability decides before the Workflow status; true skips the status read. */
  settleBeforeStatus?: (work: Work) => Promise<boolean>;
  settleTerminal: (work: Work) => Promise<unknown>;
  start: (work: Work) => Promise<void>;
}>;

type ReconciliationFamily = WorkshopWorkflowStart['kind'] | 'wiki_generation';

/** One warning per family the pass budget cut short, so repeated starvation is visible. */
function reportPassBudgetEnded(family: ReconciliationFamily, pendingItems: number): void {
  reportWorkshopFailure(new Error('Workshop Workflow reconciliation pass budget ended'), {
    level: 'warning',
    boundary: 'scheduled',
    // Wiki generation reports as publication, the subsystem its other failures use.
    subsystem: family === 'wiki_generation' ? 'publication' : family,
    operation: 'reconcile_workflow_budget',
    retryable: true,
    errorProjection: {
      kind: 'ReconciliationBudgetEnded',
      classification: family,
      counters: { pendingItems },
    },
  });
}

/** Settles each listed execution in order until the pass budget ends; the next pass takes the rest. */
async function reconcileExecutions<Work extends UnsettledWork>(
  bindings: CloudflareEnv,
  budget: AbortSignal,
  workItems: readonly Work[],
  { settleBeforeStatus, settleTerminal, start }: ExecutionOperations<Work>,
): Promise<void> {
  for (const [index, work] of workItems.entries()) {
    if (budget.aborted) {
      reportPassBudgetEnded(work.kind, workItems.length - index);
      return;
    }
    const instanceId = workshopWorkflowInstanceId(work);
    try {
      if (await settleBeforeStatus?.(work)) continue;
      // get() can throw for an absent instance. A pending business execution
      // can redrive the same ID; a failed status read never settles an outcome.
      const status = await readWorkshopWorkflowStatus(work.kind, instanceId, bindings).catch((error: unknown) => {
        if (!work.pending) throw error;
        return 'unknown';
      });
      if (status === 'complete' || status === 'errored' || status === 'terminated') {
        await settleTerminal(work);
      } else if (status === 'unknown' && work.pending) {
        await start(work);
      }
    } catch (error) {
      reportWorkshopFailure(error, {
        boundary: 'scheduled',
        subsystem: work.kind,
        operation: 'reconcile_workflow_execution',
        executionId: instanceId,
        retryable: true,
      });
    }
  }
}

/** Bounds the lanes one scheduled pass reads Workflow status for; the rest wait for the next pass. */
const WIKI_LANES_PER_RECONCILIATION = 50;

/**
 * Redrive committed starts and settle terminal instances with no business
 * result. Each family fails alone; none starts an execution after `budget`.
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
  const publication = createWorkshopPublicationReconciliationService(environment, runTransaction);
  const validation = createWorkshopValidationReconciler({
    runDatabaseOperation: withWorkshopDb,
    environment: envConfig,
  });
  const scriptReview = createScriptReviewExecutionRecovery({ runTransaction });
  const releaseScriptReview = async (attemptId: string) => {
    const agent = await getAgentByName(workerEnv.WORKSHOP_SCRIPT_REVIEW_AGENT, attemptId);
    await agent.releaseReview();
  };
  const reconcilers = [
    ['publication', async () => {
      await reconcileExecutions(
        workerEnv,
        budget,
        (await publication.listUnsettled())
          .map((work) => ({ ...work, kind: 'publication' as const, pending: work.attemptStatus === 'pending' })),
        {
          settleTerminal: (work) => publication.settleTerminal(work),
          start: (work) => startCommittedPublicationWorkflow(work, envConfig, workerEnv),
        },
      );
    }],
    ['validation', async () => {
      await reconcileExecutions(
        workerEnv,
        budget,
        (await validation.listUnsettled())
          .map((work) => ({ ...work, kind: 'validation' as const, pending: work.status === 'queued' })),
        {
          settleBeforeStatus: (work) => validation.settleExpired(work),
          settleTerminal: (work) => validation.settleTerminal(work, 'workflow_terminal'),
          start: (work) => startWorkshopValidation(work.validationRunId, envConfig, workerEnv),
        },
      );
    }],
    ['script_review', async () => {
      await reconcileExecutions(
        workerEnv,
        budget,
        (await scriptReview.listUnsettledRuns())
          .map((work) => ({ ...work, kind: 'script_review' as const, pending: work.status === 'pending' })),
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
          start: (work) => startWorkshopScriptReview(work.attemptId, envConfig, workerEnv),
        },
      );
    }],
    // Wiki generation reports as publication, the subsystem its other failures use.
    ['publication', () => reconcileWikiGenerationLanes({
      listUnsettled: (startedBefore) => withWorkshopDb(
        (database) => readUnsettledWikiGenerationLanes(database, { startedBefore, limit: WIKI_LANES_PER_RECONCILIATION }),
        envConfig,
      ),
      readStatus: async (lane) => {
        const instance = await workerEnv.WORKSHOP_WIKI_GENERATION_WORKFLOW.get(wikiGenerationLaneInstanceId(lane));
        return (await instance.status()).status;
      },
      failPending: (input) => withWorkshopDb((database) => failPendingWikiGenerationLane(database, input), envConfig),
      report: (error, lane) => reportWorkshopFailure(error, {
        boundary: 'scheduled',
        subsystem: 'publication',
        operation: 'reconcile_workflow_execution',
        executionId: wikiGenerationLaneInstanceId(lane),
        retryable: true,
      }),
      now: () => Date.now(),
      budget,
      reportBudgetEnded: (pendingLanes) => reportPassBudgetEnded('wiki_generation', pendingLanes),
    })],
  ] as const;
  await Promise.all(reconcilers.map(async ([subsystem, reconcile]) => {
    try {
      await reconcile();
    } catch (error) {
      reportWorkshopFailure(error, {
        boundary: 'scheduled',
        subsystem,
        operation: 'list_unsettled_workflow_executions',
        retryable: true,
      });
    }
  }));
}
