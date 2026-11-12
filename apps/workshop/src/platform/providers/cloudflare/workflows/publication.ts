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
import {
  refreshWorkshopConsumerPages,
} from '@/platform/providers/cloudflare/maintenance-request';
import {
  registerWorkshopObservability,
  workshopCloudflareWorkflowSentryOptions,
} from '@/platform/providers/cloudflare/observability';
import {
  startWikiWorkAfterSourceEvent,
} from '@/platform/providers/cloudflare/wiki-generation';
import {
  decodePublicationStepResult,
  PUBLICATION_WORKFLOW_STEP_RETRIES as RETRIES,
  reportPublicationWorkflowFailure as reportFailure,
  type PublicationStepOperationName,
  type PublicationStepRequest,
  type PublicationWorkflowFailureIdentity as WorkflowFailureIdentity,
} from './publication-steps';
import { createReportedStepFailures } from './step-failures';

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
      const result = await runReleasePublicationWorkflow(event.payload, {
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
        sealRegistry: (input) => run(
          'seal registry snapshot',
          input,
          'seal_registry',
        ),
        commitRegistry: (input) => run(
          'commit registry snapshot',
          input,
          'commit_registry',
        ),
        recordFailure: (input) => run(
          'record publication failure',
          input,
          'record_failure',
        ),
        waitForRegistry: (retryAfterMs) => step.sleep(
          'wait for registry writer',
          retryAfterMs,
        ),
        refreshConsumerPages: async (registryRequestId) => {
          await step.do(
            'refresh workshop consumer pages',
            { retries: RETRIES },
            async (context) => {
              try {
                const { releasePublicationId, attemptId } = publicationWorkflowInputCodec
                  .decode(event.payload).data;
                await refreshWorkshopConsumerPages(
                  request => this.ctx.exports.default.fetch(request),
                  this.env,
                  registryRequestId === undefined
                    ? { kind: 'publication', releasePublicationId, attemptId }
                    : { kind: 'requests', requestIds: [registryRequestId] },
                );
                return null;
              } catch (error) {
                if (context.attempt > RETRIES.limit) {
                  reportFailure(error, identity, context.attempt);
                  reportedStepFailures.add(error);
                }
                throw error;
              }
            },
          );
        },
      });
      if (result.data.status === 'succeeded' && workItemId !== undefined) {
        // A new release may drop entries from the Wiki and has new ones to write.
        // The event cannot fail: a missed start is repaired by the scheduled
        // publication and an operator's backfill.
        await step.do('start wiki work', { retries: RETRIES }, async () => {
          await startWikiWorkAfterSourceEvent({ kind: 'release_published', releasePublicationId: workItemId });
          return null;
        });
      }
      return result;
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
