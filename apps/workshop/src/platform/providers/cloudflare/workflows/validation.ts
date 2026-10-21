import 'server-only';

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import { instrumentWorkflowWithSentry } from '@sentry/cloudflare';

import {
  runValidationWorkflow,
} from '@/modules/validation/workflow/orchestration';
import {
  executeValidationRunOperation,
  settleValidationRunOperation,
  ValidationWorkflowBoundaryError,
  ValidationWorkflowRetryError,
  VALIDATION_WORKFLOW_STEP_MAX_RETRIES,
} from '@/modules/validation/workflow/operations';
import {
  WORKSHOP_VALIDATION_CLAIM_LEASE_SECONDS,
} from '@/platform/database/schema';
import {
  registerWorkshopObservability,
  workshopCloudflareWorkflowSentryOptions,
} from '@/platform/providers/cloudflare/observability';
import { reportWorkshopFailure } from '@/platform/observability/server';

const RETRIES = Object.freeze({
  limit: VALIDATION_WORKFLOW_STEP_MAX_RETRIES,
  backoff: 'constant' as const,
  // Workflows can pass a plain serialized Error to delay callbacks. Every
  // retry must outwait a claim that the previous attempt may have acquired.
  delay: (WORKSHOP_VALIDATION_CLAIM_LEASE_SECONDS + 1) * 1_000,
});

function reportFailure(
  error: unknown,
  executionId: string,
  attempt?: number,
): void {
  reportWorkshopFailure(error, {
    boundary: 'workflow',
    subsystem: 'validation',
    operation: 'run_validation_workflow',
    executionId,
    ...(attempt === undefined ? {} : { attempt }),
  });
}

async function runStep(
  step: WorkflowStep,
  name: string,
  input: unknown,
  workflowRunId: string,
  operation: typeof executeValidationRunOperation,
) {
  return step.do(name, { retries: RETRIES }, async (context) => {
    try {
      return await operation(input, workflowRunId);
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
        reportFailure(stepError, workflowRunId, context.attempt);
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
    try {
      return await runValidationWorkflow(event.payload, {
        fatal(message): never {
          throw new NonRetryableError(message);
        },
        execute: (input) => runStep(
          step,
          'execute validation run',
          input,
          event.instanceId,
          executeValidationRunOperation,
        ),
        settle: (input) => runStep(
          step,
          'settle validation run',
          input,
          event.instanceId,
          settleValidationRunOperation,
        ),
      });
    } catch (error) {
      reportFailure(error, event.instanceId);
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
