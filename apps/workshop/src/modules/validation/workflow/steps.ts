import 'server-only';

import {
  FatalError,
  getWorkflowMetadata,
  RetryableError,
} from 'workflow';

import {
  validationExecutionWorkflowInputCodec,
  validationExecutionWorkflowResultCodec,
  validationWorkflowRunIdSchema,
  type ValidationExecutionWorkflowResultEnvelopeV1,
} from '@/modules/validation/domain';
import { reportProjectedWorkshopFailure } from '@/platform/observability/server';

import { getWorkshopValidationWorkflowStepService } from './step-service';
import { reportWorkshopFailure } from '@/platform/observability/server';

export const VALIDATION_EXECUTION_STEP_MAX_RETRIES = 2;

function decodeInput(rawArguments: readonly unknown[]) {
  const decoded = rawArguments.length === 1
    ? validationExecutionWorkflowInputCodec.safeDecode(rawArguments[0])
    : null;
  if (decoded === null || !decoded.success) {
    throw new FatalError('Validation Workflow step input is invalid');
  }
  return decoded.data.data;
}

function workflowRunId(): string {
  const parsed = validationWorkflowRunIdSchema.safeParse(
    getWorkflowMetadata().workflowRunId,
  );
  if (!parsed.success) {
    throw new FatalError('Validation Workflow run identity is invalid');
  }
  return parsed.data;
}

function terminalResult(
  validationRunId: string,
  status: 'completed' | 'failed',
): ValidationExecutionWorkflowResultEnvelopeV1 {
  return validationExecutionWorkflowResultCodec.encode({
    validationRunId,
    status,
  });
}

function requireSettled(
  result: Awaited<ReturnType<
    ReturnType<typeof getWorkshopValidationWorkflowStepService>[
      'executeValidationAttempt'
    ]
  >>,
  operation: 'execute_validation' | 'settle_validation',
): ValidationExecutionWorkflowResultEnvelopeV1 {
  if (result.kind !== 'settled') {
    const error = new RetryableError(
      'Validation execution is waiting for a durable database claim',
      { retryAfter: result.retryAfterSeconds * 1_000 },
    );
    reportWorkshopFailure(error, {
      level: 'warning',
      boundary: 'workflow',
      subsystem: 'validation',
      operation: `retry_${operation}`,
      retryable: true,
    });
    throw error;
  }
  return terminalResult(result.run.validationRunId, result.run.status);
}

export async function executeValidationRunStep(
  ...rawArguments: readonly unknown[]
): Promise<ValidationExecutionWorkflowResultEnvelopeV1> {
  'use step';

  const input = decodeInput(rawArguments);
  return requireSettled(
    await getWorkshopValidationWorkflowStepService().executeValidationAttempt(
      input.validationRunId,
      workflowRunId(),
    ),
    'execute_validation',
  );
}
executeValidationRunStep.maxRetries = VALIDATION_EXECUTION_STEP_MAX_RETRIES;

export async function settleValidationRunStep(
  ...rawArguments: readonly unknown[]
): Promise<ValidationExecutionWorkflowResultEnvelopeV1> {
  'use step';

  const input = decodeInput(rawArguments);
  return requireSettled(
    await getWorkshopValidationWorkflowStepService().settleValidationRun(
      input.validationRunId,
      workflowRunId(),
    ),
    'settle_validation',
  );
}
settleValidationRunStep.maxRetries = VALIDATION_EXECUTION_STEP_MAX_RETRIES;

export async function reportValidationWorkflowTerminalFailureStep(
  projectedError: unknown,
): Promise<boolean> {
  'use step';

  return reportProjectedWorkshopFailure(projectedError, {
    level: 'error',
    boundary: 'workflow',
    subsystem: 'validation',
    operation: 'run_validation_workflow',
  });
}
