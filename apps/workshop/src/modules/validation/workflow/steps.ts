import 'server-only';

import {
  FatalError,
  getWorkflowMetadata,
  RetryableError,
} from 'workflow';

import type {
  ValidationExecutionWorkflowResultEnvelopeV1,
} from '@/modules/validation/domain';
import { reportProjectedWorkshopFailure } from '@/platform/observability/server';
import {
  ValidationWorkflowBoundaryError,
  ValidationWorkflowRetryError,
  VALIDATION_WORKFLOW_STEP_MAX_RETRIES,
} from './operation-policy';

function singleArgument(rawArguments: readonly unknown[]): unknown {
  if (rawArguments.length !== 1) {
    throw new FatalError('Validation Workflow step input is invalid');
  }
  return rawArguments[0];
}

function rethrowOperationError(error: unknown): never {
  if (error instanceof ValidationWorkflowBoundaryError) {
    throw new FatalError(error.message);
  }
  if (error instanceof ValidationWorkflowRetryError) {
    throw new RetryableError(error.message, { retryAfter: error.retryAfterMs });
  }
  throw error;
}

export async function executeValidationRunStep(
  ...rawArguments: readonly unknown[]
): Promise<ValidationExecutionWorkflowResultEnvelopeV1> {
  'use step';

  const { executeValidationRunOperation } = await import('./operations');
  return executeValidationRunOperation(
    singleArgument(rawArguments),
    getWorkflowMetadata().workflowRunId,
  ).catch(rethrowOperationError);
}
executeValidationRunStep.maxRetries = VALIDATION_WORKFLOW_STEP_MAX_RETRIES;

export async function settleValidationRunStep(
  ...rawArguments: readonly unknown[]
): Promise<ValidationExecutionWorkflowResultEnvelopeV1> {
  'use step';

  const { settleValidationRunOperation } = await import('./operations');
  return settleValidationRunOperation(
    singleArgument(rawArguments),
    getWorkflowMetadata().workflowRunId,
  ).catch(rethrowOperationError);
}
settleValidationRunStep.maxRetries = VALIDATION_WORKFLOW_STEP_MAX_RETRIES;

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
