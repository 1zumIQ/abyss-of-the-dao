import 'server-only';

import { getAgentByName } from 'agents';
import { DrizzleQueryError } from 'drizzle-orm';

import type {
  WorkshopRegistryPublicationRecoveryService,
} from '@daoyuan/publication/domain';
import {
  createWorkshopPublicationRecoveryService,
} from '@daoyuan/publication/server/expired-workflow-recovery';
import { createScriptReviewExecutionRecovery } from '@daoyuan/script-review/server/execution-recovery';
import {
  createWorkshopValidationRecoveryService,
} from '@daoyuan/validation/server/recovery';
import type { RegistryMetadataQueueMessageDataV1 } from '@daoyuan/registry/domain/metadata-queue-message';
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

type WorkshopWorkflowRecoveryDependencies = Readonly<{
  getRegistryPublicationRecovery: () => WorkshopRegistryPublicationRecoveryService;
  sendRegistryQueueMessage: (data: RegistryMetadataQueueMessageDataV1) => Promise<void>;
}>;

/** Each initial recovery operation is one transaction; retry only before its body starts. */
async function startRecoveryTransaction<Result>(
  environment: DeployedEnvironment,
  operation: () => Promise<Result>,
): Promise<Result> {
  if (environment !== 'preview') return operation();
  // Neon activation can exceed Hyperdrive's 15-second origin connection timeout.
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await traceOperation('workshop.recovery.first_transaction', operation);
    } catch (error) {
      if (attempt === 2 || !(error instanceof DrizzleQueryError) || error.query !== 'begin') throw error;
      const cause = error.cause;
      const connectionFailure = cause instanceof Error && (
        ('code' in cause && cause.code === '58000'
          && cause.message === 'Timed out while creating a new server connection.')
        || cause.message === 'Connection terminated unexpectedly'
      );
      if (!connectionFailure) throw error;
      await new Promise(resolve => setTimeout(resolve, 5_000));
    }
  }
}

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
  dependencies: WorkshopWorkflowRecoveryDependencies,
): Promise<void> {
  const recovery = createWorkshopPublicationRecoveryService(environment, withWorkshopDb);
  for (const settled of await startRecoveryTransaction(
    environment, () => recovery.settleExpiredPreRegistry(),
  )) {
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
    return;
  }
  if (claim !== 'settle_exhausted') return;

  let operation = 'recover_registry_head_handoff';
  try {
    // Persist the wake-up before settlement can remove the head from recovery
    // scans. The FIFO consumer waits for this release to settle, then owns refresh
    // retries even if settlement commits but its response is lost.
    await dependencies.sendRegistryQueueMessage({
      kind: 'request_committed', requestId: head.requestId,
    });
    operation = 'recover_registry_head_settlement';
    const settled = await recovery.settleExhausted(
      head, dependencies.getRegistryPublicationRecovery(),
    );
    reportWorkshopFailure(new Error(settled === 'failed'
      ? 'Workshop publication failed by recovery'
      : 'Workshop publication completed by recovery'), {
      level: 'warning',
      boundary: 'scheduled',
      subsystem: 'publication',
      operation: `recover_registry_head_settled_${settled}`,
      retryable: settled === 'failed',
      ...identity,
    });
  } catch (error) {
    reportWorkshopFailure(error, {
      boundary: 'scheduled',
      subsystem: 'publication',
      operation,
      retryable: true,
      ...identity,
    });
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
  const candidates = await startRecoveryTransaction(
    environment, () => recovery.listExpiredValidationWorkflowRuns(),
  );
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
  for (const run of await startRecoveryTransaction(
    environment, () => recovery.listUnsettledRuns(),
  )) {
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
 * attempts. Restarts stopped, expired Registry/validation executors or settles
 * them after bounded restarts are exhausted; business state stays in Neon.
 */
export async function recoverWorkshopExpiredWorkflows(
  workerEnv: CloudflareEnv,
  dependencies: WorkshopWorkflowRecoveryDependencies,
): Promise<void> {
  const environment = workerEnv.DAOYUAN_ENVIRONMENT;
  if (environment !== 'preview' && environment !== 'production') {
    throw new Error('Workshop Workflow recovery is disabled outside deployed environments');
  }
  const results = await Promise.allSettled([
    traceOperation('workshop.recovery.publication', () => (
      recoverPublication(
        environment,
        workerEnv.WORKSHOP_PUBLICATION_WORKFLOW,
        dependencies,
      )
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
