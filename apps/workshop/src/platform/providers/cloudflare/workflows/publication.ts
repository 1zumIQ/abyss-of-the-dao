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
import {
  publicationWorkflowInputCodec,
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
import { cloudflareWorkflowInstanceId } from '../workflow-instance-id';
import { createReportedStepFailures } from './step-failures';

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
  onTerminalReport: (error: unknown) => void,
) {
  return step.do(name, { retries: RETRIES }, async (context) => {
    let persistedResult: unknown;
    try {
      persistedResult = await dispatch({
        operation,
        persisted,
        identity,
        attempt: context.attempt,
      });
    } catch (error) {
      // The step invocation itself failed, for example by exceeding its CPU limit.
      if (context.attempt > RETRIES.limit) {
        reportFailure(error, identity, context.attempt);
        onTerminalReport(error);
      }
      throw error;
    }
    const result = decodePublicationStepResult(persistedResult);
    if ('output' in result) return result.output;
    if (result.reported) {
      onTerminalReport(result.error);
    } else if (
      result.error instanceof NonRetryableError
      || context.attempt > RETRIES.limit
    ) {
      reportFailure(result.error, identity, context.attempt);
      onTerminalReport(result.error);
    }
    throw result.error;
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
    const reportedStepFailures = createReportedStepFailures();
    // Each step runs in its own invocation; this one only orchestrates them.
    const dispatch: PublicationStepDispatch = (request) => (
      this.ctx.exports.WorkshopPublicationStepEntrypoint.runStep(request)
    );
    const run = (
      name: string,
      input: unknown,
      operation: PublicationStepOperationName,
    ) => runStep(step, name, input, identity, operation, dispatch, reportedStepFailures.add);

    try {
      if (!decodedInput.success) {
        throw Object.assign(
          new NonRetryableError('Publication Workflow durable boundary is invalid'),
          { cause: decodedInput.error },
        );
      }
      if (event.instanceId !== cloudflareWorkflowInstanceId(
        'publication', decodedInput.data.data.attemptId,
      )) {
        throw new NonRetryableError('Publication Workflow instance does not match its attempt');
      }
      return await runReleasePublicationWorkflow(decodedInput.data, {
        fatal(message, cause): never {
          throw Object.assign(
            new NonRetryableError(message),
            cause === undefined ? {} : { cause },
          );
        },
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
          await step.do('send publication to Registry Queue', { retries: RETRIES }, async () => {
            await publishWorkshopRegistryMetadataQueueMessage({ kind: 'request_committed', requestId });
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
      reportFailure(
        error,
        identity,
        undefined,
        reportedStepFailures.has(error),
      );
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
