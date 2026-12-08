import 'server-only';

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import { instrumentWorkflowWithSentry } from '@sentry/cloudflare';
import { markWorkflowStep, runInvocation } from '@daoyuan/monitoring/invocation';

import { validationExecutionWorkflowInputCodec } from '@daoyuan/validation/domain';
import {
  runValidationWorkflow,
} from '@daoyuan/validation/workflow/orchestration';
import {
  createValidationWorkflowOperations,
} from '@daoyuan/validation/workflow/operations';
import { getWorkshopValidationWorkflowStepService } from '@/platform/validation/workflow-step-service';
import {
  registerWorkshopObservability,
  workshopCloudflareWorkflowSentryOptions,
} from '@/platform/providers/cloudflare/observability-server';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { cloudflareWorkflowInstanceId } from '../workflow-instance-id';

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
    registerWorkshopObservability();
    const decodedInput = validationExecutionWorkflowInputCodec.safeDecode(event.payload);
    if (!decodedInput.success) {
      const error = Object.assign(
        new NonRetryableError('Validation Workflow durable boundary is invalid'),
        { cause: decodedInput.error },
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
      const error = new NonRetryableError('Validation Workflow instance does not match its run');
      reportFailure(error, identity);
      throw error;
    }
    // Each replay of the run is an invocation of its own, which a runtime termination may end.
    return runInvocation(
      { trigger: 'workflow', operation: 'run_validation_workflow', ...identity },
      () => runValidationWorkflow({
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
      }),
      { announce: true },
    );
  }
}

const InstrumentedWorkshopValidationWorkflow = instrumentWorkflowWithSentry(
  workshopCloudflareWorkflowSentryOptions,
  WorkshopValidationWorkflowBase,
);

export class WorkshopValidationWorkflow
  extends InstrumentedWorkshopValidationWorkflow {}
