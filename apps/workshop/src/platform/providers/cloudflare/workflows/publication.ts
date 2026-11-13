import 'server-only';

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import { instrumentWorkflowWithSentry } from '@sentry/cloudflare';

import {
  runReleasePublicationWorkflow,
} from '@daoyuan/publication/workflow/orchestration';
import { PublicationWorkflowTerminalError } from '@daoyuan/publication/workflow/terminal-error';
import {
  publicationWorkflowInputCodec,
  publicationWorkflowRunId,
} from '@daoyuan/publication/domain';
import { publishWorkshopRegistryMetadataQueueMessage } from '@/platform/registry/metadata-queue-publisher';
import {
  registerWorkshopObservability,
  workshopCloudflareWorkflowSentryOptions,
} from '@/platform/providers/cloudflare/observability';
import {
  decodePublicationStepResult,
  PUBLICATION_WORKFLOW_STEP_RETRIES as RETRIES,
  reportPublicationWorkflowFailure as reportFailure,
  type PublicationStepOperationName,
  type PublicationStepRequest,
  type PublicationWorkflowFailureIdentity as WorkflowFailureIdentity,
} from './publication-steps';

export {
  WorkshopPublicationStepEntrypoint,
  type PublicationStepRequest,
  type PublicationStepResult,
} from './publication-steps';

type PublicationStepDispatch = (request: PublicationStepRequest) => Promise<unknown>;

function runStep(
  step: WorkflowStep,
  name: string,
  persisted: unknown,
  identity: WorkflowFailureIdentity,
  operation: PublicationStepOperationName,
  dispatch: PublicationStepDispatch,
) {
  return step.do(name, { retries: RETRIES }, async (context) => {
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
  });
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
    const run = (
      name: string,
      input: unknown,
      operation: PublicationStepOperationName,
    ) => runStep(step, name, input, identity, operation, dispatch);

    try {
      return await runReleasePublicationWorkflow(decodedInput.data, {
        fatal: fail,
        registerAttempt: (input) => run(
          'register publication attempt',
          input,
          'register_attempt',
        ),
        listAssets: (input) => run(
          'list publication assets',
          input,
          'list_assets',
        ),
        publishAsset: (input) => run(
          `publish asset ${input.data.objectId}`,
          input,
          'publish_asset',
        ),
        buildArtifact: (input) => run(
          'build publication artifact',
          input,
          'build_artifact',
        ),
        prepareRegistry: (input) => run(
          'prepare registry publication',
          input,
          'prepare_registry',
        ),
        handoffToRegistryQueue: async (requestId) => {
          await step.do('send publication to Registry Queue', { retries: RETRIES }, async (context) => {
            try {
              await publishWorkshopRegistryMetadataQueueMessage({ kind: 'request_committed', requestId });
            } catch (error) {
              if (context.attempt > RETRIES.limit) reportFailure(error, identity, context.attempt);
              throw error;
            }
            return null;
          });
        },
        recordFailure: (input) => run(
          'record publication failure',
          input,
          'record_failure',
        ),
      });
    } catch (error) {
      // A classified terminal outcome also records the run-level warning.
      if (error instanceof PublicationWorkflowTerminalError) reportFailure(error, identity);
      throw error;
    }
  }
}

const InstrumentedWorkshopReleasePublicationWorkflow =
  instrumentWorkflowWithSentry(
    workshopCloudflareWorkflowSentryOptions,
    WorkshopReleasePublicationWorkflowBase,
  );

export class WorkshopReleasePublicationWorkflow
  extends InstrumentedWorkshopReleasePublicationWorkflow {}
