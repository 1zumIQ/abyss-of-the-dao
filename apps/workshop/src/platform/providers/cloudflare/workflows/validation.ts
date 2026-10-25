import 'server-only';

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import { instrumentWorkflowWithSentry } from '@sentry/cloudflare';

import { validationExecutionWorkflowInputCodec } from '@daoyuan/validation/domain';
import {
  runValidationWorkflow,
} from '@daoyuan/validation/workflow/orchestration';
import {
  createValidationWorkflowOperations,
  ValidationWorkflowBoundaryError,
  ValidationWorkflowRetryError,
  VALIDATION_WORKFLOW_STEP_MAX_RETRIES,
} from '@daoyuan/validation/workflow/operations';
import { getWorkshopValidationWorkflowStepService } from '@/platform/validation/workflow-step-service';
import {
  WORKSHOP_VALIDATION_CLAIM_LEASE_SECONDS,
} from '@daoyuan/database/workshop/schema';
import {
  registerWorkshopObservability,
  workshopCloudflareWorkflowSentryOptions,
} from '@/platform/providers/cloudflare/observability';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server';
import { createReportedStepFailures } from './step-failures';

const {
  executeValidationRunOperation,
  settleValidationRunOperation,
} = createValidationWorkflowOperations(getWorkshopValidationWorkflowStepService);

const RETRIES = Object.freeze({
  limit: VALIDATION_WORKFLOW_STEP_MAX_RETRIES,
  backoff: 'constant' as const,
  // Workflows can pass a plain serialized Error to delay callbacks. Every
  // retry must outwait a claim that the previous attempt may have acquired.
  delay: (WORKSHOP_VALIDATION_CLAIM_LEASE_SECONDS + 1) * 1_000,
});

type WorkflowFailureIdentity = Readonly<{
  executionId: string;
  /** Validation run from the durable input; absent when that input is invalid. */
  workItemId?: string;
}>;

function validationRunIdOf(payload: unknown): string | undefined {
  const decoded = validationExecutionWorkflowInputCodec.safeDecode(payload);
  return decoded.success ? decoded.data.data.validationRunId : undefined;
}

function reportFailure(
  error: unknown,
  identity: WorkflowFailureIdentity,
  attempt?: number,
  level?: 'warning',
): void {
  reportWorkshopFailure(error, {
    ...(level === undefined ? {} : { level }),
    boundary: 'workflow',
    subsystem: 'validation',
    operation: 'run_validation_workflow',
    executionId: identity.executionId,
    ...(identity.workItemId === undefined ? {} : { workItemId: identity.workItemId }),
    ...(attempt === undefined ? {} : { attempt }),
  });
}

async function runStep(
  step: WorkflowStep,
  name: string,
  input: unknown,
  identity: WorkflowFailureIdentity,
  operation: typeof executeValidationRunOperation,
  onTerminalReport: (error: unknown) => void,
) {
  return step.do(name, { retries: RETRIES }, async (context) => {
    try {
      return await operation(input, identity.executionId, context.attempt);
    } catch (error) {
      const stepError = error instanceof ValidationWorkflowBoundaryError
        ? Object.assign(new NonRetryableError(error.message), { cause: error })
        : error;
      if (
        (stepError instanceof NonRetryableError || context.attempt > RETRIES.limit)
        && (
          operation === settleValidationRunOperation
          || !(stepError instanceof ValidationWorkflowRetryError)
        )
      ) {
        // Expected execute contention can still recover in settle.
        reportFailure(stepError, identity, context.attempt);
        onTerminalReport(stepError);
      }
      throw stepError;
    }
  });
}

class WorkshopValidationWorkflowBase extends WorkflowEntrypoint<
  CloudflareEnv,
  unknown
> {
  async run(
    event: Readonly<WorkflowEvent<unknown>>,
    step: WorkflowStep,
  ) {
    registerWorkshopObservability();
    const workItemId = validationRunIdOf(event.payload);
    const identity: WorkflowFailureIdentity = {
      executionId: event.instanceId,
      ...(workItemId === undefined ? {} : { workItemId }),
    };
    const reportedStepFailures = createReportedStepFailures();
    try {
      return await runValidationWorkflow(event.payload, {
        fatal(message, cause): never {
          throw Object.assign(
            new NonRetryableError(message),
            cause === undefined ? {} : { cause },
          );
        },
        execute: (input) => runStep(
          step,
          'execute validation run',
          input,
          identity,
          executeValidationRunOperation,
          reportedStepFailures.add,
        ),
        settle: (input) => runStep(
          step,
          'settle validation run',
          input,
          identity,
          settleValidationRunOperation,
          reportedStepFailures.add,
        ),
      });
    } catch (error) {
      reportFailure(
        error,
        identity,
        undefined,
        reportedStepFailures.has(error) ? 'warning' : undefined,
      );
      throw error;
    }
  }
}

const InstrumentedWorkshopValidationWorkflow = instrumentWorkflowWithSentry(
  workshopCloudflareWorkflowSentryOptions,
  WorkshopValidationWorkflowBase,
);

export class WorkshopValidationWorkflow
  extends InstrumentedWorkshopValidationWorkflow {}
