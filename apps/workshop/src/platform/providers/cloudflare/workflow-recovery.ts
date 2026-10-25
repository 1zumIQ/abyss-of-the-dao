import 'server-only';

import {
  createWorkshopPublicationRecoveryService,
} from '@daoyuan/publication/server/expired-workflow-recovery';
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

type RecoveryIdentity = Readonly<{ workItemId?: string; executionId?: string }>;

function reportRecoveryIssue(
  subsystem: 'publication' | 'validation',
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

/** Restarts only expired, failed Workflow executors; business state stays in Neon. */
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
  ]);
  for (const [index, result] of results.entries()) {
    if (result.status === 'fulfilled') continue;
    const subsystem = index === 0 ? 'publication' : 'validation';
    reportWorkshopFailure(result.reason, {
      boundary: 'scheduled',
      subsystem,
      operation: 'recover_expired_workflow',
      retryable: true,
    });
  }
}
