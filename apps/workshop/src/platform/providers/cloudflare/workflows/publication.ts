import 'server-only';

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import { instrumentWorkflowWithSentry } from '@sentry/cloudflare';
import { markWorkflowStep, runInvocation } from '@daoyuan/monitoring/invocation';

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
import {
  registerWorkshopObservability,
  workshopCloudflareWorkflowSentryOptions,
} from '@/platform/providers/cloudflare/observability-server';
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
  return step.do(name, { retries: RETRIES }, markWorkflowStep({ operation: name, ...identity }, async (context) => {
    const finalAttempt = context.attempt > RETRIES.limit;
    let result: ReturnType<typeof decodePublicationStepResult>;
    try {
      result = decodePublicationStepResult(await dispatch({
        operation,
        persisted,
        identity,
        attempt: context.attempt,
        finalAttempt,
      }));
    } catch (error) {
      // No step attempt observed this failure: its invocation failed, for
      // example by exceeding its CPU limit, or it returned an invalid result.
      if (finalAttempt || error instanceof NonRetryableError) {
        reportFailure(error, identity, context.attempt);
      }
      throw error;
    }
    // The step attempt reported its own terminal failure.
    if ('error' in result) throw result.error;
    return result.output;
  }));
}

class WorkshopReleasePublicationWorkflowBase extends WorkflowEntrypoint<
  CloudflareEnv,
  unknown
> {
  async run(
    event: Readonly<WorkflowEvent<unknown>>,
    step: WorkflowStep,
  ) {
    registerWorkshopObservability();
    const decodedInput = publicationWorkflowInputCodec.safeDecode(event.payload);
    const workItemId = decodedInput.success ? decodedInput.data.data.releasePublicationId : undefined;
    const identity: WorkflowFailureIdentity = {
      executionId: event.instanceId,
      ...(workItemId === undefined ? {} : { workItemId }),
    };
    // Each replay of the run is an invocation of its own, which a runtime termination may end.
    return runInvocation(
      { trigger: 'workflow', operation: 'run_publication_workflow', ...identity },
      async () => {
        // Each failure is reported once, where it is observed: steps report their
        // own, and the run reports the failures it raises itself.
        const fail = (message: string, cause?: unknown): never => {
          const error = Object.assign(
            new NonRetryableError(message),
            cause === undefined ? {} : { cause },
          );
          reportFailure(error, identity);
          throw error;
        };
        if (!decodedInput.success) {
          return fail('Publication Workflow durable boundary is invalid', decodedInput.error);
        }
        if (event.instanceId !== publicationWorkflowRunId(decodedInput.data.data.attemptId)) {
          return fail('Publication Workflow instance does not match its attempt');
        }
        // Each step runs in its own invocation; this one only orchestrates them.
        const dispatch: PublicationStepDispatch = (request) => (
          this.ctx.exports.WorkshopPublicationStepEntrypoint.runStep(request)
        );

        try {
          return await runReleasePublicationWorkflow(decodedInput.data, {
            fatal: fail,
            run: (name, operation, input) => runStep(step, name, input, identity, operation, dispatch),
            handoffToRegistryQueue: async (name, requestId) => {
              await step.do(name, { retries: RETRIES }, markWorkflowStep({ operation: name, ...identity }, async (context) => {
                try {
                  await publishWorkshopRegistryMetadataQueueMessage({ kind: 'request_committed', requestId });
                } catch (error) {
                  if (context.attempt > RETRIES.limit) reportFailure(error, identity, context.attempt);
                  throw error;
                }
                return null;
              }));
            },
          });
        } catch (error) {
          // A classified terminal outcome also records the run-level warning.
          if (error instanceof PublicationWorkflowTerminalError) reportFailure(error, identity);
          throw error;
        }
      },
      { announce: true },
    );
  }
}

const InstrumentedWorkshopReleasePublicationWorkflow =
  instrumentWorkflowWithSentry(
    workshopCloudflareWorkflowSentryOptions,
    WorkshopReleasePublicationWorkflowBase,
  );

export class WorkshopReleasePublicationWorkflow
  extends InstrumentedWorkshopReleasePublicationWorkflow {}
