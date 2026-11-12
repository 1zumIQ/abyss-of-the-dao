import 'server-only';

import { getAgentByName } from 'agents';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import { createWorkshopPublicationReconciliationService } from '@daoyuan/publication/server/workflow-reconciliation';
import { createScriptReviewExecutionRecovery } from '@daoyuan/script-review/server/execution-recovery';
import { createWorkshopValidationReconciler } from '@daoyuan/validation/server/workflow-start';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server';

import { withWorkshopDb } from '@/platform/database';
import { startCommittedPublicationWorkflow } from '@/platform/publication/workflow-start';
import { startWorkshopScriptReview } from '@/platform/script-review/workflow-start';
import { startWorkshopValidation } from '@/platform/validation/workflow-start';

import {
  readWorkshopWorkflowStatus,
  workshopWorkflowInstanceId,
  type WorkshopWorkflowStart,
} from './workflow-start';

type UnsettledWork = WorkshopWorkflowStart & Readonly<{
  pending: boolean;
  workflowRunId?: string | null;
  deadlineAt?: Date;
}>;

async function reconcileExecutions<Work extends UnsettledWork>(
  bindings: CloudflareEnv,
  workItems: readonly Work[],
  settle: (work: Work, reason: 'deadline' | 'workflow_terminal') => Promise<unknown>,
  start: (work: Work) => Promise<void>,
): Promise<void> {
  for (const work of workItems) {
    const instanceId = workshopWorkflowInstanceId(work);
    try {
      if (work.deadlineAt !== undefined && work.deadlineAt.getTime() <= Date.now()) {
        await settle(work, 'deadline');
        continue;
      }
      if (work.workflowRunId != null && work.workflowRunId !== instanceId) {
        throw new Error('The unsettled execution does not match its Workflow ID');
      }
      // get() can throw for an absent instance. A pending business execution
      // can redrive the same ID; a failed status read never settles an outcome.
      const status = await readWorkshopWorkflowStatus(work.kind, instanceId, bindings).catch((error: unknown) => {
        if (!work.pending) throw error;
        return 'unknown';
      });
      if (status === 'complete' || status === 'errored' || status === 'terminated') {
        await settle(work, 'workflow_terminal');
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

/** Redrive committed starts and settle terminal instances with no business result. */
export async function reconcileWorkshopWorkflows(workerEnv: CloudflareEnv): Promise<void> {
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
  const reconcilers = [
    ['publication', async () => {
      await reconcileExecutions(
        workerEnv,
        (await publication.listUnsettled())
          .map((work) => ({ ...work, kind: 'publication' as const, pending: work.attemptStatus === 'pending' })),
        (work) => publication.settleTerminal(work),
        (work) => startCommittedPublicationWorkflow(work, envConfig, workerEnv),
      );
    }],
    ['validation', async () => {
      await reconcileExecutions(
        workerEnv,
        (await validation.listUnsettled())
          .map((work) => ({ ...work, kind: 'validation' as const, pending: work.status === 'queued' })),
        (work, reason) => validation.settleTerminal(work, reason),
        (work) => startWorkshopValidation(work.validationRunId, envConfig, workerEnv),
      );
    }],
    ['script_review', async () => {
      await reconcileExecutions(
        workerEnv,
        (await scriptReview.listUnsettledRuns())
          .map((work) => ({ ...work, kind: 'script_review' as const, pending: work.status === 'pending' })),
        async (work) => {
          if (await scriptReview.settleAbandonedRun(work)) {
            const agent = await getAgentByName(workerEnv.WORKSHOP_SCRIPT_REVIEW_AGENT, work.attemptId);
            await agent.releaseReview();
          }
        },
        (work) => startWorkshopScriptReview(work.attemptId, envConfig, workerEnv),
      );
    }],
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
