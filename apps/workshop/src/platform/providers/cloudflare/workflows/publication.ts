import 'server-only';

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import * as Effect from 'effect/Effect';
import { markWorkflowStep } from '@daoyuan/monitoring/invocation';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  runReleasePublicationWorkflow,
} from '@daoyuan/publication/workflow/orchestration';
import { PublicationWorkflowTerminalError } from '@daoyuan/publication/workflow/terminal-error';
import {
  PUBLICATION_WORKFLOW_STEP_RETRIES as RETRIES,
  type PublicationWorkflowOperationName,
} from '@daoyuan/publication/workflow/operations';
import {
  publicationWorkflowInputCodec,
} from '@daoyuan/publication/domain';
import { publicationWorkflowRunId } from '@daoyuan/publication/domain/attempt';
import { publishWorkshopRegistryMetadataQueueMessage } from '@/platform/registry/metadata-queue-publisher';
import { workshopWorkflow } from '@/platform/providers/cloudflare/observed-entry';
import { workflowRejection } from './workflow-rejection';
import {
  decodePublicationStepResult,
  reportPublicationWorkflowFailure as reportFailure,
  type PublicationStepRequest,
  type PublicationWorkflowFailureIdentity as WorkflowFailureIdentity,
} from './publication-steps';

type PublicationStepDispatch = (request: PublicationStepRequest) => Promise<unknown>;

function runStep(
  step: WorkflowStep,
  name: string,
  persisted: unknown,
  identity: WorkflowFailureIdentity,
  operation: PublicationWorkflowOperationName,
  dispatch: PublicationStepDispatch,
) {
  return step.do(name, { retries: RETRIES }, markWorkflowStep({ operation: name, ...identity }, (context) => {
    const finalAttempt = context.attempt > RETRIES.limit;
    return runPromise(portStep(() => dispatch({
      operation,
      persisted,
      identity,
      attempt: context.attempt,
      finalAttempt,
    })).pipe(
      Effect.flatMap((dispatched) => Effect.try({ try: () => decodePublicationStepResult(dispatched, finalAttempt), catch: (error) => error })),
      // No step attempt observed this failure: its invocation failed, for
      // example by exceeding its CPU limit, or it returned an invalid result.
      Effect.tapError((error) => Effect.sync(() => {
        if (finalAttempt || error instanceof NonRetryableError) reportFailure(error, identity, context.attempt);
      })),
      // The step attempt reported its own terminal failure.
      Effect.flatMap((result) => ('error' in result ? Effect.fail(result.error) : Effect.succeed(result.output))),
    ));
  }));
}

class WorkshopReleasePublicationWorkflowBase extends WorkflowEntrypoint<
  CloudflareEnv,
  unknown
> {
  run(
    event: Readonly<WorkflowEvent<unknown>>,
    step: WorkflowStep,
  ) {
    const decodedInput = publicationWorkflowInputCodec.safeDecode(event.payload);
    const workItemId = decodedInput.success ? decodedInput.data.data.releasePublicationId : undefined;
    const identity: WorkflowFailureIdentity = {
      executionId: event.instanceId,
      ...(workItemId === undefined ? {} : { workItemId }),
    };
    // Each failure is reported once, where it is observed: steps report their
    // own, and the run reports the failures it raises itself.
    const reject = (reason: Parameters<typeof workflowRejection>[1], message: string, cause?: unknown): never => {
      const error = workflowRejection('PublicationWorkflowRejected', reason, message, cause);
      reportFailure(error, identity);
      throw error;
    };
    // Each step runs in its own invocation; this one only orchestrates them.
    const dispatch: PublicationStepDispatch = (request) => (
      this.ctx.exports.WorkshopPublicationStepEntrypoint.runStep(request)
    );
    return runPromise(Effect.gen(function* () {
      if (!decodedInput.success) {
        return reject('input_invalid', 'Publication Workflow durable boundary is invalid', decodedInput.error);
      }
      if (event.instanceId !== publicationWorkflowRunId(decodedInput.data.data.attemptId)) {
        return reject('instance_mismatch', 'Publication Workflow instance does not match its attempt');
      }
      const input = decodedInput.data;
      return yield* portStep(() => runReleasePublicationWorkflow(input, {
        fatal: (message, cause) => reject('step_output_invalid', message, cause),
        run: (name, operation, stepInput) => runStep(step, name, stepInput, identity, operation, dispatch),
        handoffToRegistryQueue: (name, requestId) => runPromise(Effect.asVoid(portStep(() => step.do(
          name,
          { retries: RETRIES },
          markWorkflowStep({ operation: name, ...identity }, (context) => runPromise(portStep(
            () => publishWorkshopRegistryMetadataQueueMessage({ kind: 'request_committed', requestId }),
          ).pipe(
            Effect.tapError((error) => Effect.sync(() => {
              if (context.attempt > RETRIES.limit) reportFailure(error, identity, context.attempt);
            })),
            Effect.as(null),
          ))),
        )))),
      })).pipe(
        // A classified terminal outcome also records the run-level warning.
        Effect.tapError((error) => Effect.sync(() => {
          if (error instanceof PublicationWorkflowTerminalError) reportFailure(error, identity);
        })),
      );
    }));
  }
}

/** Each replay of the run is an announced invocation of its own, which a runtime termination may end. */
export const WorkshopReleasePublicationWorkflow = workshopWorkflow(WorkshopReleasePublicationWorkflowBase, {
  operation: 'run_publication_workflow',
  subsystem: 'publication',
  identify: (event) => {
    const decoded = publicationWorkflowInputCodec.safeDecode(event.payload);
    return decoded.success ? { workItemId: decoded.data.data.releasePublicationId } : {};
  },
});
export type WorkshopReleasePublicationWorkflow = WorkshopReleasePublicationWorkflowBase;
