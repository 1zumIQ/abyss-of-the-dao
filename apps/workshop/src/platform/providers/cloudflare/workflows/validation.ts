import 'server-only';

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';

import {
  runValidationWorkflow,
} from '@/modules/validation/workflow/orchestration';
import {
  executeValidationRunOperation,
  settleValidationRunOperation,
  ValidationWorkflowBoundaryError,
  ValidationWorkflowRetryError,
} from '@/modules/validation/workflow/operations';

const RETRIES = Object.freeze({
  limit: 2,
  backoff: 'constant' as const,
  delay: ({ error }: Readonly<{ error: Error }>) => (
    error instanceof ValidationWorkflowRetryError
      ? error.retryAfterMs
      : 1_000
  ),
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

export class WorkshopValidationWorkflow extends WorkflowEntrypoint<
  CloudflareEnv,
  unknown
> {
  async run(
    event: Readonly<WorkflowEvent<unknown>>,
    step: WorkflowStep,
  ) {
    return runValidationWorkflow(event.payload, {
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
  }
}
