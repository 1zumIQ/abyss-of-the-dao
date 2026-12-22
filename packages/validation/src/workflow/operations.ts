import 'server-only';

import {
  validationExecutionWorkflowResultCodec,
  type ValidationExecutionWorkflowResultEnvelopeV1,
} from '@daoyuan/validation/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { WorkshopValidationService } from '@daoyuan/validation/server/service';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

export class ValidationWorkflowRetryError extends Error {
  readonly _tag = 'ValidationWorkflowRetryError';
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
): ValidationExecutionWorkflowResultEnvelopeV1 | null {
  if (result.kind === 'obsolete') return null;
  // The service recorded the attempt's failure; the step only has to fail for it to run again.
  if (result.kind !== 'settled') throw new ValidationWorkflowRetryError({ cause: result.cause });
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
  ) {
    return (
      validationRunId: string,
      executionId: string,
      attempt?: number,
      finalAttempt?: boolean,
    ) => runPromise(Effect.gen(function* () {
      return requireSettled(
        (yield* awaitPort(stepService()[method](validationRunId, executionId, attempt, finalAttempt))),
      );
    }));
  }

  return Object.freeze({
    executeValidationRunOperation: operation('executeValidationAttempt'),
    settleValidationRunOperation: operation('settleValidationRun'),
  });
}
