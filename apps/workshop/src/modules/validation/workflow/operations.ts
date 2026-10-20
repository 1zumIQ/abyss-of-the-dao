import 'server-only';

import {
  validationExecutionWorkflowInputCodec,
  validationExecutionWorkflowResultCodec,
  validationWorkflowRunIdSchema,
  type ValidationExecutionWorkflowResultEnvelopeV1,
} from '@/modules/validation/domain';
import { getWorkshopValidationWorkflowStepService } from './step-service';
import { reportWorkshopFailure } from '@/platform/observability/server';
import {
  ValidationWorkflowBoundaryError,
  ValidationWorkflowRetryError,
} from './operation-policy';

export {
  ValidationWorkflowBoundaryError,
  ValidationWorkflowRetryError,
  VALIDATION_WORKFLOW_STEP_MAX_RETRIES,
} from './operation-policy';

function requireSettled(
  result: Awaited<ReturnType<
    ReturnType<typeof getWorkshopValidationWorkflowStepService>[
      'executeValidationAttempt'
    ]
  >>,
  operation: 'execute_validation' | 'settle_validation',
  workflowRunId: string,
): ValidationExecutionWorkflowResultEnvelopeV1 {
  if (result.kind !== 'settled') {
    const error = new ValidationWorkflowRetryError(result.retryAfterSeconds * 1_000);
    reportWorkshopFailure(error, {
      level: 'warning',
      boundary: 'workflow',
      subsystem: 'validation',
      operation: `retry_${operation}`,
      executionId: workflowRunId,
      retryable: true,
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
    throw new ValidationWorkflowBoundaryError('Validation Workflow step input is invalid');
  }
  return decoded.data.data;
}

function runId(rawWorkflowRunId: string): string {
  const parsed = validationWorkflowRunIdSchema.safeParse(rawWorkflowRunId);
  if (!parsed.success) {
    throw new ValidationWorkflowBoundaryError(
      'Validation Workflow run identity is invalid',
    );
  }
  return parsed.data;
}

export async function executeValidationRunOperation(
  persistedInput: unknown,
  rawWorkflowRunId: string,
): Promise<ValidationExecutionWorkflowResultEnvelopeV1> {
  const input = decodeInput(persistedInput);
  const workflowRunId = runId(rawWorkflowRunId);
  return requireSettled(
    await getWorkshopValidationWorkflowStepService().executeValidationAttempt(
      input.validationRunId,
      workflowRunId,
    ),
    'execute_validation',
    workflowRunId,
  );
}

export async function settleValidationRunOperation(
  persistedInput: unknown,
  rawWorkflowRunId: string,
): Promise<ValidationExecutionWorkflowResultEnvelopeV1> {
  const input = decodeInput(persistedInput);
  const workflowRunId = runId(rawWorkflowRunId);
  return requireSettled(
    await getWorkshopValidationWorkflowStepService().settleValidationRun(
      input.validationRunId,
      workflowRunId,
    ),
    'settle_validation',
    workflowRunId,
  );
}
