import 'server-only';

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import { markWorkflowStep } from '@daoyuan/monitoring/invocation';

import { validationExecutionWorkflowInputCodec } from '@daoyuan/validation/domain';
import {
  runValidationWorkflow,
} from '@daoyuan/validation/workflow/orchestration';
import {
  createValidationWorkflowOperations,
} from '@daoyuan/validation/workflow/operations';
import { getWorkshopValidationWorkflowStepService } from '@/platform/validation/workflow-step-service';
import { workshopWorkflow } from '@/platform/providers/cloudflare/observed-entry';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { cloudflareWorkflowInstanceId } from '../workflow-instance-id';
import { workflowRejection } from './workflow-rejection';

const {
  executeValidationRunOperation,
  settleValidationRunOperation,
} = createValidationWorkflowOperations(getWorkshopValidationWorkflowStepService);

const RETRIES = Object.freeze({
  limit: 2,
  backoff: 'constant' as const,
  delay: 1_000,
});

type WorkflowFailureIdentity = Readonly<{
  executionId: string;
  /** Validation run from the durable input; absent when that input is invalid. */
  workItemId?: string;
}>;

function reportFailure(
  error: unknown,
  identity: WorkflowFailureIdentity,
  attempt?: number,
): void {
  reportWorkshopFailure(error, {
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
  validationRunId: string,
  identity: WorkflowFailureIdentity,
  operation: typeof executeValidationRunOperation,
) {
  return step.do(name, { retries: RETRIES }, markWorkflowStep({ operation: name, ...identity }, async (context) => {
    const finalAttempt = context.attempt > RETRIES.limit;
    try {
      return await operation(validationRunId, identity.executionId, context.attempt, finalAttempt);
    } catch (error) {
      // The service reports a failure the step retries; this reports the one
      // the step will not retry.
      if (error instanceof NonRetryableError || finalAttempt) {
        reportFailure(error, identity, context.attempt);
      }
      throw error;
    }
  }));
}

class WorkshopValidationWorkflowBase extends WorkflowEntrypoint<
  CloudflareEnv,
  unknown
> {
  async run(
    event: Readonly<WorkflowEvent<unknown>>,
    step: WorkflowStep,
  ) {
    const decodedInput = validationExecutionWorkflowInputCodec.safeDecode(event.payload);
    if (!decodedInput.success) {
      const error = workflowRejection(
        'ValidationWorkflowRejected',
        'input_invalid',
        'Validation Workflow durable boundary is invalid',
        decodedInput.error,
      );
      reportFailure(error, { executionId: event.instanceId });
      throw error;
    }
    const { validationRunId } = decodedInput.data.data;
    const identity: WorkflowFailureIdentity = {
      executionId: event.instanceId,
      workItemId: validationRunId,
    };
    if (event.instanceId !== cloudflareWorkflowInstanceId('validation', validationRunId)) {
      const error = workflowRejection(
        'ValidationWorkflowRejected',
        'instance_mismatch',
        'Validation Workflow instance does not match its run',
      );
      reportFailure(error, identity);
      throw error;
    }
    return runValidationWorkflow({
      execute: () => runStep(
        step,
        'execute validation run',
        validationRunId,
        identity,
        executeValidationRunOperation,
      ),
      settle: () => runStep(
        step,
        'settle validation run',
        validationRunId,
        identity,
        settleValidationRunOperation,
      ),
    });
  }
}

/** Each replay of the run is an announced invocation of its own, which a runtime termination may end. */
export const WorkshopValidationWorkflow = workshopWorkflow(WorkshopValidationWorkflowBase, {
  operation: 'run_validation_workflow',
  subsystem: 'validation',
  identify: (event) => {
    const decoded = validationExecutionWorkflowInputCodec.safeDecode(event.payload);
    return decoded.success ? { workItemId: decoded.data.data.validationRunId } : {};
  },
});
export type WorkshopValidationWorkflow = WorkshopValidationWorkflowBase;
