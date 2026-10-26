import 'server-only';

import {
  validationExecutionWorkflowInputCodec,
  validationExecutionWorkflowResultCodec,
  validationWorkflowRunIdSchema,
  type ValidationExecutionWorkflowResultEnvelopeV1,
} from '@daoyuan/validation/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server';
import type { WorkshopValidationService } from '@daoyuan/validation/server/service';
import {
  ValidationWorkflowBoundaryError,
  ValidationWorkflowRetryError,
} from './operation-policy';

export {
  ValidationWorkflowBoundaryError,
  ValidationWorkflowRetryError,
  VALIDATION_WORKFLOW_STEP_MAX_RETRIES,
} from './operation-policy';

/** The database-backed Validation steps a Workflow invocation runs. */
export type ValidationWorkflowStepService = Pick<
  WorkshopValidationService<WorkshopDatabaseTransaction>,
  'executeValidationAttempt' | 'settleValidationRun'
>;

function requireSettled(
  result: Awaited<ReturnType<ValidationWorkflowStepService['executeValidationAttempt']>>,
  operation: 'execute_validation' | 'settle_validation',
  workflowRunId: string,
  validationRunId: string,
  attempt: number | undefined,
): ValidationExecutionWorkflowResultEnvelopeV1 {
  if (result.kind !== 'settled') {
    const error = new ValidationWorkflowRetryError(result.retryAfterSeconds * 1_000);
    reportWorkshopFailure(error, {
      level: 'warning',
      boundary: 'workflow',
      subsystem: 'validation',
      operation: `retry_${operation}`,
      executionId: workflowRunId,
      workItemId: validationRunId,
      ...(attempt === undefined ? {} : { attempt }),
      retryable: true,
      errorProjection: { kind: 'ValidationWorkflowRetry', reason: result.kind },
    });
    throw error;
  }
  return validationExecutionWorkflowResultCodec.encode({
    validationRunId: result.run.validationRunId,
    status: result.run.status,
  });
}

function decodeInput(persistedInput: unknown) {
  const decoded = validationExecutionWorkflowInputCodec.safeDecode(persistedInput);
  if (!decoded.success) {
    // The decoder issues name the rejected fields; the persisted value is not copied.
    throw new ValidationWorkflowBoundaryError(
      'Validation Workflow step input is invalid',
      { cause: decoded.error },
    );
  }
  return decoded.data.data;
}

function runId(rawWorkflowRunId: string): string {
  const parsed = validationWorkflowRunIdSchema.safeParse(rawWorkflowRunId);
  if (!parsed.success) {
    throw new ValidationWorkflowBoundaryError(
      'Validation Workflow run identity is invalid',
      { cause: parsed.error },
    );
  }
  return parsed.data;
}

/**
 * Workflow step operations over the configured step service. The service is
 * resolved per call, so a Workflow invocation opens its database lazily.
 */
export function createValidationWorkflowOperations(
  stepService: () => ValidationWorkflowStepService,
) {
  /** `attempt` is the provider's 1-based step attempt; it only labels diagnostics. */
  async function executeValidationRunOperation(
    persistedInput: unknown,
    rawWorkflowRunId: string,
    attempt?: number,
  ): Promise<ValidationExecutionWorkflowResultEnvelopeV1> {
    const input = decodeInput(persistedInput);
    const workflowRunId = runId(rawWorkflowRunId);
    return requireSettled(
      await stepService().executeValidationAttempt(
        input.validationRunId,
        workflowRunId,
        attempt,
      ),
      'execute_validation',
      workflowRunId,
      input.validationRunId,
      attempt,
    );
  }

  async function settleValidationRunOperation(
    persistedInput: unknown,
    rawWorkflowRunId: string,
    attempt?: number,
  ): Promise<ValidationExecutionWorkflowResultEnvelopeV1> {
    const input = decodeInput(persistedInput);
    const workflowRunId = runId(rawWorkflowRunId);
    return requireSettled(
      await stepService().settleValidationRun(
        input.validationRunId,
        workflowRunId,
        attempt,
      ),
      'settle_validation',
      workflowRunId,
      input.validationRunId,
      attempt,
    );
  }

  return Object.freeze({ executeValidationRunOperation, settleValidationRunOperation });
}
