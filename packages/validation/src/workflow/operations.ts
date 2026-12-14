import 'server-only';

import {
  validationExecutionWorkflowResultCodec,
  type ValidationExecutionWorkflowResultEnvelopeV1,
} from '@daoyuan/validation/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import type { WorkshopValidationService } from '@daoyuan/validation/server/service';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

export class ValidationWorkflowRetryError extends Error {
  readonly code = 'VALIDATION_WORKFLOW_RETRY';

  constructor(options?: ErrorOptions) {
    super('Validation execution encountered a retryable failure', options);
    this.name = 'ValidationWorkflowRetryError';
  }
}

/** The database-backed Validation steps a Workflow invocation runs. */
export type ValidationWorkflowStepService = Pick<
  WorkshopValidationService<WorkshopDatabaseTransaction>,
  'executeValidationAttempt' | 'settleValidationRun'
>;

function requireSettled(
  result: Awaited<ReturnType<ValidationWorkflowStepService['executeValidationAttempt']>>,
  operation: 'execute_validation' | 'settle_validation',
  executionId: string,
  validationRunId: string,
  attempt: number | undefined,
): ValidationExecutionWorkflowResultEnvelopeV1 | null {
  if (result.kind === 'obsolete') return null;
  if (result.kind !== 'settled') {
    const error = new ValidationWorkflowRetryError();
    reportWorkshopFailure(error, {
      level: 'warning',
      boundary: 'workflow',
      subsystem: 'validation',
      operation: `retry_${operation}`,
      executionId,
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

/**
 * Workflow step operations over the configured step service. The service is
 * resolved per call, so a Workflow invocation opens its database lazily.
 */
export function createValidationWorkflowOperations(
  stepService: () => ValidationWorkflowStepService,
) {
  function operation(
    method: keyof ValidationWorkflowStepService,
    phase: 'execute_validation' | 'settle_validation',
  ) {
    return (
      validationRunId: string,
      executionId: string,
      attempt?: number,
      finalAttempt?: boolean,
    ) => runPromise(Effect.gen(function* () {
      return requireSettled(
        (yield* awaitPort(stepService()[method](validationRunId, executionId, attempt, finalAttempt))),
        phase,
        executionId,
        validationRunId,
        attempt,
      );
    }));
  }

  return Object.freeze({
    executeValidationRunOperation: operation('executeValidationAttempt', 'execute_validation'),
    settleValidationRunOperation: operation('settleValidationRun', 'settle_validation'),
  });
}
