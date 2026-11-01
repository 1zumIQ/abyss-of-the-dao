import 'server-only';

import { getAgentByName } from 'agents';

import {
  createWorkshopPublicationRecoveryService,
} from '@daoyuan/publication/server/expired-workflow-recovery';
import { createScriptReviewExecutionRecovery } from '@daoyuan/script-review/server/execution-recovery';
import {
  createWorkshopValidationRecoveryService,
} from '@daoyuan/validation/server/recovery';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server';
import { traceOperation } from '@daoyuan/monitoring/tracing';

import {
  cloudflareWorkflowInstanceId,
  isCloudflareValidationWorkflowInstanceOf,
} from './workflow-instance-id';
import { withWorkshopDb } from '@/platform/database';
import { workshopValidationBindings } from '@/platform/validation/bindings';

type DeployedEnvironment = 'preview' | 'production';

type RecoverySubsystem = 'publication' | 'validation' | 'script_review';

type RecoveryIdentity = Readonly<{ workItemId?: string; actionId?: string; executionId?: string }>;

function reportRecoveryIssue(
  subsystem: RecoverySubsystem,
  operation: string,
  identity: RecoveryIdentity = {},
): void {
  reportWorkshopFailure(new Error('Workshop Workflow recovery requires attention'), {
    boundary: 'scheduled',
    subsystem,
    operation,
    retryable: false,
    ...identity,
  });
}

/** A failed execution restarted by recovery; the restarted run reports its own outcome. */
function reportRecoveryRestart(
  subsystem: 'publication' | 'validation',
  operation: string,
  identity: RecoveryIdentity,
): void {
  reportWorkshopFailure(new Error('Workshop Workflow execution restarted by recovery'), {
    level: 'warning',
    boundary: 'scheduled',
    subsystem,
    operation,
    retryable: true,
    ...identity,
  });
}

async function recoverPublication(
  environment: DeployedEnvironment,
  binding: Workflow,
): Promise<void> {
  const recovery = createWorkshopPublicationRecoveryService(environment, withWorkshopDb);
  for (const settled of await recovery.settleExpiredPreRegistry()) {
    reportWorkshopFailure(new Error('Publication execution lease expired before Registry preparation'), {
      level: 'warning',
      boundary: 'scheduled',
      subsystem: 'publication',
      operation: 'recover_pre_registry_settled',
      retryable: true,
      workItemId: settled.releasePublicationId,
      actionId: settled.attemptId,
      executionId: settled.workflowRunId,
    });
  }
  const head = await recovery.readExpiredHead();
  if (head === null) return;
  if (head.kind === 'inconsistent') {
    reportRecoveryIssue('publication', 'recover_registry_head_inconsistent', {
      workItemId: head.requestId,
    });
    return;
  }
  const identity = { workItemId: head.requestId, executionId: head.workflowRunId };
  if (head.workflowRunId !== cloudflareWorkflowInstanceId(
    'publication',
    head.attemptId,
  )) {
    reportRecoveryIssue('publication', 'recover_registry_head_run_invalid', {
      workItemId: head.requestId,
    });
    return;
  }

  const instance = await binding.get(head.workflowRunId);
  const status = await instance.status();
  if (status.status !== 'errored' && status.status !== 'terminated') {
    if (
      status.status === 'complete'
      || status.status === 'unknown'
    ) {
      reportRecoveryIssue('publication', 'recover_registry_head_provider_mismatch', identity);
    }
    return;
  }
  const claim = await recovery.claimExpired(head);
  if (claim === 'claimed') {
    await instance.restart();
    reportRecoveryRestart('publication', 'recover_registry_head_restarted', identity);
  } else if (claim === 'exhausted') {
    reportRecoveryIssue('publication', 'recover_registry_head_exhausted', identity);
  }
}

async function recoverValidation(
  environment: DeployedEnvironment,
  binding: Workflow,
): Promise<void> {
  const recovery = createWorkshopValidationRecoveryService({
    bindings: workshopValidationBindings,
    environment: { DAOYUAN_ENVIRONMENT: environment },
  });
  const candidates = await recovery.listExpiredValidationWorkflowRuns();
  for (const candidate of candidates) {
    const identity = {
      workItemId: candidate.validationRunId,
      executionId: candidate.workflowRunId,
    };
    try {
      if (!isCloudflareValidationWorkflowInstanceOf(
        candidate.workflowRunId,
        candidate.validationRunId,
      )) {
        await recovery.observeExpiredValidationWorkflowRun(candidate);
        reportRecoveryIssue('validation', 'recover_validation_run_invalid', {
          workItemId: candidate.validationRunId,
        });
        continue;
      }
      const instance = await binding.get(candidate.workflowRunId);
      const status = await instance.status();
      if (status.status !== 'errored' && status.status !== 'terminated') {
        await recovery.observeExpiredValidationWorkflowRun(candidate);
        if (status.status === 'complete' || status.status === 'unknown') {
          reportRecoveryIssue('validation', 'recover_validation_provider_mismatch', identity);
        }
        continue;
      }
      const claim = await recovery.claimExpiredValidationWorkflowRun(candidate);
      if (claim.kind === 'restart') {
        await instance.restart();
        reportRecoveryRestart('validation', 'recover_validation_restarted', identity);
      } else if (claim.kind === 'settle_exhausted') {
        const settled = await recovery.settleExhaustedValidationWorkflowRun(claim);
        if (settled.kind !== 'settled') {
          reportRecoveryIssue('validation', 'recover_validation_settlement_incomplete', identity);
        }
      }
    } catch (error) {
      await recovery.observeExpiredValidationWorkflowRun(candidate).catch(() => undefined);
      reportWorkshopFailure(error, {
        boundary: 'scheduled',
        subsystem: 'validation',
        operation: 'recover_validation_instance',
        ...identity,
        retryable: true,
      });
    }
  }
}

/** Fails attempts whose Workflow run finished unsettled, then releases their Agents. */
async function recoverScriptReview(
  environment: DeployedEnvironment,
  workerEnv: CloudflareEnv,
): Promise<void> {
  const recovery = createScriptReviewExecutionRecovery({
    runTransaction: (operation) => withWorkshopDb(
      (database) => database.transaction(operation),
      { DAOYUAN_ENVIRONMENT: environment },
    ),
  });
  for (const run of await recovery.listUnsettledRuns()) {
    const identity = { actionId: run.attemptId, executionId: run.workflowRunId };
    try {
      if (run.workflowRunId !== cloudflareWorkflowInstanceId('script-review', run.attemptId)) {
        reportRecoveryIssue('script_review', 'recover_script_review_run_invalid', { actionId: run.attemptId });
        continue;
      }
      const instance = await workerEnv.WORKSHOP_SCRIPT_REVIEW_WORKFLOW.get(run.workflowRunId);
      const { status } = await instance.status();
      if (status === 'unknown') {
        reportRecoveryIssue('script_review', 'recover_script_review_provider_mismatch', identity);
        continue;
      }
      if (status !== 'errored' && status !== 'terminated' && status !== 'complete') continue;
      if (!await recovery.settleAbandonedRun(run)) continue;
      reportWorkshopFailure(new Error('Script Review attempt failed by recovery'), {
        level: 'warning',
        boundary: 'scheduled',
        subsystem: 'script_review',
        operation: 'recover_script_review_settled',
        retryable: true,
        ...identity,
      });
      const agent = await getAgentByName(workerEnv.WORKSHOP_SCRIPT_REVIEW_AGENT, run.attemptId);
      await agent.releaseReview();
    } catch (error) {
      reportWorkshopFailure(error, {
        boundary: 'scheduled',
        subsystem: 'script_review',
        operation: 'recover_script_review_instance',
        retryable: true,
        ...identity,
      });
    }
  }
}

/**
 * Settles expired pre-Registry publications and abandoned Script Review
 * attempts, and restarts expired Registry/validation executors.
 */
export async function recoverWorkshopExpiredWorkflows(
  workerEnv: CloudflareEnv,
): Promise<void> {
  const environment = workerEnv.DAOYUAN_ENVIRONMENT;
  if (environment !== 'preview' && environment !== 'production') {
    throw new Error('Workshop Workflow recovery is disabled outside deployed environments');
  }
  const results = await Promise.allSettled([
    traceOperation('workshop.recovery.publication', () => (
      recoverPublication(environment, workerEnv.WORKSHOP_PUBLICATION_WORKFLOW)
    )),
    traceOperation('workshop.recovery.validation', () => (
      recoverValidation(environment, workerEnv.WORKSHOP_VALIDATION_WORKFLOW)
    )),
    traceOperation('workshop.recovery.script_review', () => (
      recoverScriptReview(environment, workerEnv)
    )),
  ]);
  const subsystems: readonly RecoverySubsystem[] = ['publication', 'validation', 'script_review'];
  for (const [index, result] of results.entries()) {
    if (result.status === 'fulfilled') continue;
    reportWorkshopFailure(result.reason, {
      boundary: 'scheduled',
      subsystem: subsystems[index]!,
      operation: 'recover_expired_workflow',
      retryable: true,
    });
  }
}
