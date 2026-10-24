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
} from '@/modules/publication/workflow/orchestration';
import {
  publicationWorkflowInputCodec,
  publicationWorkflowPublishRegistryStepOutputCodec,
  publicationWorkflowSealRegistryStepOutputCodec,
} from '@/modules/publication/domain';
import {
  refreshWorkshopConsumerPages,
} from '@/platform/providers/cloudflare/maintenance-request';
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

function releasePublicationIdOf(payload: unknown): string | undefined {
  const decoded = publicationWorkflowInputCodec.safeDecode(payload);
  return decoded.success ? decoded.data.data.releasePublicationId : undefined;
}

/**
 * Workflows serializes a step's thrown error, so the run-level catch receives a
 * different object than the step attempt reported. Name and message identify
 * that same failure without hiding a later, distinct one.
 */
function stepFailureKey(error: unknown): string | null {
  return error instanceof Error ? `${error.name}\u0000${error.message}` : null;
}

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
    const workItemId = releasePublicationIdOf(event.payload);
    const identity: WorkflowFailureIdentity = {
      executionId: event.instanceId,
      ...(workItemId === undefined ? {} : { workItemId }),
    };
    const reportedStepFailures = new Set<string>();
    const onTerminalReport = (error: unknown) => {
      const key = stepFailureKey(error);
      if (key !== null) reportedStepFailures.add(key);
    };
    const wasReportedByStep = (error: unknown) => {
      const key = stepFailureKey(error);
      return key !== null && reportedStepFailures.has(key);
    };
    // Each step runs in its own invocation; this one only orchestrates them.
    const dispatch: PublicationStepDispatch = (request) => (
      this.ctx.exports.WorkshopPublicationStepEntrypoint.runStep(request)
    );
    const run = (
      name: string,
      input: unknown,
      operation: PublicationStepOperationName,
    ) => runStep(step, name, input, identity, operation, dispatch, onTerminalReport);

    try {
      return await runReleasePublicationWorkflow(event.payload, {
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
        publishAsset: (input, objectId) => run(
          `publish asset ${objectId}`,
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
        publishRegistry: async (input) => {
          const persistedSeal = await run(
            'seal registry snapshot',
            input,
            'seal_registry',
          );
          const sealed = publicationWorkflowSealRegistryStepOutputCodec.decode(
            persistedSeal,
          ).data;
          if (sealed.status !== 'completed') {
            return publicationWorkflowPublishRegistryStepOutputCodec.encode(
              sealed,
            );
          }
          return run(
            'commit registry snapshot',
            input,
            'commit_registry',
          );
        },
        recordFailure: (input) => run(
          'record publication failure',
          input,
          'record_failure',
        ),
        waitForRegistry: (retryAfterMs) => step.sleep(
          'wait for registry writer',
          retryAfterMs,
        ),
        refreshConsumerPages: async () => {
          await step.do(
            'refresh workshop consumer pages',
            { retries: RETRIES },
            async (context) => {
              try {
                await refreshWorkshopConsumerPages(
                  request => this.ctx.exports.default.fetch(request),
                  this.env,
                );
                return null;
              } catch (error) {
                if (context.attempt > RETRIES.limit) {
                  reportFailure(error, identity, context.attempt);
                  onTerminalReport(error);
                }
                throw error;
              }
            },
          );
        },
      });
    } catch (error) {
      reportFailure(
        error,
        identity,
        undefined,
        wasReportedByStep(error),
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
