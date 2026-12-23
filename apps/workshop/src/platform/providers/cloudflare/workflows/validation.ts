import 'server-only';

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from 'cloudflare:workers';
import * as Effect from 'effect/Effect';
import { markWorkflowStep } from '@daoyuan/monitoring/invocation';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { validationExecutionWorkflowInputCodec } from '@daoyuan/validation/domain';
import {
  runValidationWorkflow,
} from '@daoyuan/validation/workflow/orchestration';
import {
  createValidationWorkflowOperations,
} from '@daoyuan/validation/workflow/operations';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { getWorkshopValidationWorkflowStepService } from '@/platform/validation/workflow-step-service';
import { workshopWorkflow } from '@/platform/providers/cloudflare/observed-entry';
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

type WorkflowIdentity = Readonly<{
  executionId: string;
  workItemId: string;
}>;

function runStep(
  step: WorkflowStep,
  name: string,
  validationRunId: string,
  identity: WorkflowIdentity,
  operation: typeof executeValidationRunOperation,
) {
  return step.do(name, { retries: RETRIES }, markWorkflowStep({ operation: name, ...identity }, (context) => {
    const finalAttempt = context.attempt > RETRIES.limit;
    return operation(validationRunId, identity.executionId, context.attempt, finalAttempt);
  }));
}

/** `workshopWorkflow` reports each failed attempt and what the run itself raises. */
class WorkshopValidationWorkflowBase extends WorkflowEntrypoint<
  CloudflareEnv,
  unknown
> {
  run(
    event: Readonly<WorkflowEvent<unknown>>,
    step: WorkflowStep,
  ) {
    return runPromise(Effect.gen(function* () {
      const decodedInput = validationExecutionWorkflowInputCodec.safeDecode(event.payload);
      if (!decodedInput.success) {
        const error = workflowRejection(
          'ValidationWorkflowRejected',
          'input_invalid',
          'Validation Workflow durable boundary is invalid',
          decodedInput.error,
        );
        return yield* Effect.fail(error);
      }
      const { validationRunId } = decodedInput.data.data;
      const identity: WorkflowIdentity = {
        executionId: event.instanceId,
        workItemId: validationRunId,
      };
      if (event.instanceId !== cloudflareWorkflowInstanceId('validation', validationRunId)) {
        const error = workflowRejection(
          'ValidationWorkflowRejected',
          'instance_mismatch',
          'Validation Workflow instance does not match its run',
        );
        return yield* Effect.fail(error);
      }
      return yield* portStep(() => runValidationWorkflow({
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
        reportInvalidResult: (error) => reportWorkshopFailure(error, {
          boundary: 'workflow',
          subsystem: 'validation',
          operation: 'decode_validation_step_result',
          stage: error.stage,
          terminal: false,
          ...identity,
        }),
      }));
    }));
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
