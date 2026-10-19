import 'server-only';

import {
  createWorkshopPublicationRecoveryService,
} from '@/modules/publication/server/expired-workflow-recovery';
import {
  createWorkshopValidationRecoveryService,
} from '@/modules/validation/server/recovery';
import { reportWorkshopFailure } from '@/platform/observability/server';

import {
  cloudflareWorkflowInstanceId,
  isCloudflareValidationWorkflowInstanceOf,
} from './workflow-instance-id';

type DeployedEnvironment = 'preview' | 'production';

function reportRecoveryIssue(
  subsystem: 'publication' | 'validation',
  operation: string,
  requestId?: string,
): void {
  reportWorkshopFailure(new Error('Workshop Workflow recovery requires attention'), {
    boundary: 'scheduled',
    subsystem,
    operation,
    retryable: false,
    ...(requestId === undefined ? {} : { requestId }),
  });
}

async function recoverPublication(
  environment: DeployedEnvironment,
  binding: Workflow,
): Promise<void> {
  const recovery = createWorkshopPublicationRecoveryService(environment);
  const head = await recovery.readExpiredHead();
  if (head === null) return;
  if (head.kind === 'inconsistent') {
    reportRecoveryIssue('publication', 'recover_registry_head_inconsistent', head.requestId);
    return;
  }
  if (head.workflowRunId !== cloudflareWorkflowInstanceId(
    'publication',
    head.attemptId,
  )) {
    reportRecoveryIssue('publication', 'recover_registry_head_run_invalid', head.requestId);
    return;
  }

  const instance = await binding.get(head.workflowRunId);
  const status = await instance.status();
  if (status.status !== 'errored' && status.status !== 'terminated') {
    if (
      status.status === 'complete'
      || status.status === 'unknown'
    ) {
      reportRecoveryIssue('publication', 'recover_registry_head_provider_mismatch', head.requestId);
    }
    return;
  }
  const claim = await recovery.claimExpired(head);
  if (claim === 'claimed') {
    await instance.restart();
  } else if (claim === 'exhausted') {
    reportRecoveryIssue('publication', 'recover_registry_head_exhausted', head.requestId);
  }
}

async function recoverValidation(
  environment: DeployedEnvironment,
  binding: Workflow,
): Promise<void> {
  const recovery = createWorkshopValidationRecoveryService({
    environment: { DAOYUAN_ENVIRONMENT: environment },
  });
  const candidates = await recovery.listExpiredValidationWorkflowRuns();
  for (const candidate of candidates) {
    try {
      if (!isCloudflareValidationWorkflowInstanceOf(
        candidate.workflowRunId,
        candidate.validationRunId,
      )) {
        await recovery.observeExpiredValidationWorkflowRun(candidate);
        reportRecoveryIssue(
          'validation', 'recover_validation_run_invalid', candidate.validationRunId,
        );
        continue;
      }
      const instance = await binding.get(candidate.workflowRunId);
      const status = await instance.status();
      if (status.status !== 'errored' && status.status !== 'terminated') {
        await recovery.observeExpiredValidationWorkflowRun(candidate);
        if (status.status === 'complete' || status.status === 'unknown') {
          reportRecoveryIssue(
            'validation', 'recover_validation_provider_mismatch', candidate.validationRunId,
          );
        }
        continue;
      }
      const claim = await recovery.claimExpiredValidationWorkflowRun(candidate);
      if (claim.kind === 'restart') {
        await instance.restart();
      } else if (claim.kind === 'settle_exhausted') {
        const settled = await recovery.settleExhaustedValidationWorkflowRun(claim);
        if (settled.kind !== 'settled') {
          reportRecoveryIssue(
            'validation', 'recover_validation_settlement_incomplete', candidate.validationRunId,
          );
        }
      }
    } catch (error) {
      await recovery.observeExpiredValidationWorkflowRun(candidate).catch(() => undefined);
      reportWorkshopFailure(error, {
        boundary: 'scheduled',
        subsystem: 'validation',
        operation: 'recover_validation_instance',
        requestId: candidate.validationRunId,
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
    recoverPublication(environment, workerEnv.WORKSHOP_PUBLICATION_WORKFLOW),
    recoverValidation(environment, workerEnv.WORKSHOP_VALIDATION_WORKFLOW),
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
