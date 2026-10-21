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
  publicationWorkflowPublishRegistryStepOutputCodec,
  publicationWorkflowSealRegistryStepOutputCodec,
} from '@/modules/publication/domain';
import {
  projectPublicationWorkflowError,
  PublicationWorkflowTerminalError,
} from '@/modules/publication/workflow/terminal-error';
import {
  buildPublicationArtifactOperation,
  commitRegistrySnapshotOperation,
  listUnverifiedPublicationAssetsOperation,
  prepareRegistryPublicationOperation,
  PublicationWorkflowBoundaryError,
  PublicationWorkflowRetryError,
  PUBLICATION_WORKFLOW_STEP_MAX_RETRIES,
  publishPublicationAssetOperation,
  sealRegistrySnapshotOperation,
  recordPublicationExecutionFailureOperation,
  registerPublicationAttemptOperation,
  type PublicationWorkflowOperationContext,
} from '@/modules/publication/workflow/operations';
import {
  refreshWorkshopConsumerPages,
} from '@/platform/providers/cloudflare/maintenance-request';
import {
  registerWorkshopObservability,
  workshopCloudflareWorkflowSentryOptions,
} from '@/platform/providers/cloudflare/observability';
import { reportWorkshopFailure } from '@/platform/observability/server';

type PublicationOperationResult =
  | Awaited<ReturnType<typeof buildPublicationArtifactOperation>>
  | Awaited<ReturnType<typeof listUnverifiedPublicationAssetsOperation>>
  | Awaited<ReturnType<typeof prepareRegistryPublicationOperation>>
  | Awaited<ReturnType<typeof publishPublicationAssetOperation>>
  | Awaited<ReturnType<typeof sealRegistrySnapshotOperation>>
  | Awaited<ReturnType<typeof commitRegistrySnapshotOperation>>
  | Awaited<ReturnType<typeof recordPublicationExecutionFailureOperation>>
  | Awaited<ReturnType<typeof registerPublicationAttemptOperation>>;

type PublicationOperation = (
  persisted: unknown,
  context: PublicationWorkflowOperationContext,
) => Promise<PublicationOperationResult>;

const RETRIES = Object.freeze({
  limit: PUBLICATION_WORKFLOW_STEP_MAX_RETRIES,
  backoff: 'constant' as const,
  delay: ({ error }: Readonly<{ error: Error }>) => (
    error instanceof PublicationWorkflowRetryError
      ? error.retryAfterMs ?? 1_000
      : 1_000
  ),
});

function reportFailure(
  error: unknown,
  executionId: string,
  attempt?: number,
): void {
  reportWorkshopFailure(error, {
    // A classified terminal outcome's original exception was already reported
    // at error level by the step attempt that observed it.
    ...(error instanceof PublicationWorkflowTerminalError ? { level: 'warning' as const } : {}),
    boundary: 'workflow',
    subsystem: 'publication',
    operation: 'run_publication_workflow',
    executionId,
    ...(attempt === undefined ? {} : { attempt }),
    errorProjection: projectPublicationWorkflowError(error),
  });
}

function runStep(
  step: WorkflowStep,
  name: string,
  persisted: unknown,
  workflowRunId: string,
  operation: PublicationOperation,
) {
  return step.do(name, { retries: RETRIES }, async (context) => {
    try {
      return await operation(persisted, {
        workflowRunId,
        attempt: context.attempt,
      });
    } catch (error) {
      const stepError = error instanceof PublicationWorkflowBoundaryError
        ? Object.assign(new NonRetryableError(error.message), { cause: error })
        : error;
      if (stepError instanceof NonRetryableError || context.attempt > RETRIES.limit) {
        // Capture the thrown object with owner context before the SDK's step hook.
        reportFailure(stepError, workflowRunId, context.attempt);
      }
      throw stepError;
    }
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
    const run = (
      name: string,
      input: unknown,
      operation: PublicationOperation,
    ) => runStep(step, name, input, event.instanceId, operation);

    try {
      return await runReleasePublicationWorkflow(event.payload, {
        fatal(message): never {
          throw new NonRetryableError(message);
        },
        registerAttempt: (input) => run(
          'register publication attempt',
          input,
          registerPublicationAttemptOperation,
        ),
        listAssets: (input) => run(
          'list publication assets',
          input,
          listUnverifiedPublicationAssetsOperation,
        ),
        publishAsset: (input, objectId) => run(
          `publish asset ${objectId}`,
          input,
          publishPublicationAssetOperation,
        ),
        buildArtifact: (input) => run(
          'build publication artifact',
          input,
          buildPublicationArtifactOperation,
        ),
        prepareRegistry: (input) => run(
          'prepare registry publication',
          input,
          prepareRegistryPublicationOperation,
        ),
        publishRegistry: async (input) => {
          const persistedSeal = await run(
            'seal registry snapshot',
            input,
            sealRegistrySnapshotOperation,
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
            commitRegistrySnapshotOperation,
          );
        },
        recordFailure: (input) => run(
          'record publication failure',
          input,
          recordPublicationExecutionFailureOperation,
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
                  reportFailure(error, event.instanceId, context.attempt);
                }
                throw error;
              }
            },
          );
        },
      });
    } catch (error) {
      reportFailure(error, event.instanceId);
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
