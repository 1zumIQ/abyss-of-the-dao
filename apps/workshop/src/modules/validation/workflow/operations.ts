import 'server-only';

import {
  validationExecutionWorkflowInputCodec,
  validationExecutionWorkflowResultCodec,
  validationWorkflowRunIdSchema,
  type ValidationExecutionWorkflowResultEnvelopeV1,
} from '@/modules/validation/domain';
import { getWorkshopValidationWorkflowStepService } from './step-service';

export class ValidationWorkflowBoundaryError extends Error {
  readonly code = 'VALIDATION_WORKFLOW_BOUNDARY_INVALID';

  constructor() {
    super('Validation Workflow durable boundary is invalid');
    this.name = 'ValidationWorkflowBoundaryError';
  }
}

export class ValidationWorkflowRetryError extends Error {
  readonly code = 'VALIDATION_WORKFLOW_RETRY';

  constructor(readonly retryAfterMs: number) {
    super('Validation execution is waiting for a durable database claim');
    this.name = 'ValidationWorkflowRetryError';
  }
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
): ValidationExecutionWorkflowResultEnvelopeV1 {
  if (result.kind !== 'settled') {
    throw new ValidationWorkflowRetryError(result.retryAfterSeconds * 1_000);
  }
  return terminalResult(result.run.validationRunId, result.run.status);
}

function decodeInput(persistedInput: unknown) {
  const decoded = validationExecutionWorkflowInputCodec.safeDecode(persistedInput);
  if (!decoded.success) throw new ValidationWorkflowBoundaryError();
  return decoded.data.data;
}

function runId(rawWorkflowRunId: string): string {
  const parsed = validationWorkflowRunIdSchema.safeParse(rawWorkflowRunId);
  if (!parsed.success) throw new ValidationWorkflowBoundaryError();
  return parsed.data;
}

export async function executeValidationRunOperation(
  persistedInput: unknown,
  rawWorkflowRunId: string,
): Promise<ValidationExecutionWorkflowResultEnvelopeV1> {
  const input = decodeInput(persistedInput);
  return requireSettled(
    await getWorkshopValidationWorkflowStepService().executeValidationAttempt(
      input.validationRunId,
      runId(rawWorkflowRunId),
    ),
  );
}

export async function settleValidationRunOperation(
  persistedInput: unknown,
  rawWorkflowRunId: string,
): Promise<ValidationExecutionWorkflowResultEnvelopeV1> {
  const input = decodeInput(persistedInput);
  return requireSettled(
    await getWorkshopValidationWorkflowStepService().settleValidationRun(
      input.validationRunId,
      runId(rawWorkflowRunId),
    ),
  );
}
