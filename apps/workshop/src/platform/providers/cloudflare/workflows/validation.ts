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
  limit: 2,
  backoff: 'constant' as const,
  // Workflows can pass a plain serialized Error to delay callbacks. Every
  // retry must outwait a claim that the previous attempt may have acquired.
  delay: (WORKSHOP_VALIDATION_CLAIM_LEASE_SECONDS + 1) * 1_000,
});

async function runStep(
  step: WorkflowStep,
  name: string,
  input: unknown,
  workflowRunId: string,
  operation: typeof executeValidationRunOperation,
) {
  return step.do(name, { retries: RETRIES }, async () => {
    try {
      return await operation(input, workflowRunId);
    } catch (error) {
      if (error instanceof ValidationWorkflowBoundaryError) {
        throw new NonRetryableError(error.message);
      }
      throw error;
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
      reportWorkshopFailure(error, {
        boundary: 'workflow',
        subsystem: 'validation',
        operation: 'run_validation_workflow',
      });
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
