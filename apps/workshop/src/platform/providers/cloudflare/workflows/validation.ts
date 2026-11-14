import 'server-only';

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import { instrumentWorkflowWithSentry } from '@sentry/cloudflare';

import {
  VALIDATION_WORKFLOW_STEP_MAX_RETRIES,
  validationExecutionWorkflowInputCodec,
} from '@daoyuan/validation/domain';
import {
  runValidationWorkflow,
} from '@daoyuan/validation/workflow/orchestration';
import {
  createValidationWorkflowOperations,
  ValidationWorkflowRetryError,
} from '@daoyuan/validation/workflow/operations';
import { getWorkshopValidationWorkflowStepService } from '@/platform/validation/workflow-step-service';
import {
  registerWorkshopObservability,
  workshopCloudflareWorkflowSentryOptions,
} from '@/platform/providers/cloudflare/observability-server';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { cloudflareWorkflowInstanceId } from '../workflow-instance-id';
import { createReportedStepFailures } from './step-failures';

const {
  executeValidationRunOperation,
  settleValidationRunOperation,
} = createValidationWorkflowOperations(getWorkshopValidationWorkflowStepService);

const RETRIES = Object.freeze({
  limit: VALIDATION_WORKFLOW_STEP_MAX_RETRIES,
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
  validationRunId: string,
  identity: WorkflowFailureIdentity,
  operation: typeof executeValidationRunOperation,
  onTerminalReport: (error: unknown) => void,
) {
  return step.do(name, { retries: RETRIES }, async (context) => {
    try {
      return await operation(validationRunId, identity.executionId, context.attempt);
    } catch (error) {
      if (
        (error instanceof NonRetryableError || context.attempt > RETRIES.limit)
        && (
          operation === settleValidationRunOperation
          || !(error instanceof ValidationWorkflowRetryError)
        )
      ) {
        // A retryable execute failure can still be recorded by settle.
        reportFailure(error, identity, context.attempt);
        onTerminalReport(error);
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
    const decodedInput = validationExecutionWorkflowInputCodec.safeDecode(event.payload);
    const workItemId = decodedInput.success ? decodedInput.data.data.validationRunId : undefined;
    const identity: WorkflowFailureIdentity = {
      executionId: event.instanceId,
      ...(workItemId === undefined ? {} : { workItemId }),
    };
    const reportedStepFailures = createReportedStepFailures();
    try {
      if (!decodedInput.success) {
        throw Object.assign(
          new NonRetryableError('Validation Workflow durable boundary is invalid'),
          { cause: decodedInput.error },
        );
      }
      const { validationRunId } = decodedInput.data.data;
      if (event.instanceId !== cloudflareWorkflowInstanceId('validation', validationRunId)) {
        throw new NonRetryableError('Validation Workflow instance does not match its run');
      }
      return await runValidationWorkflow({
        execute: () => runStep(
          step,
          'execute validation run',
          validationRunId,
          identity,
          executeValidationRunOperation,
          reportedStepFailures.add,
        ),
        settle: () => runStep(
          step,
          'settle validation run',
          validationRunId,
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
