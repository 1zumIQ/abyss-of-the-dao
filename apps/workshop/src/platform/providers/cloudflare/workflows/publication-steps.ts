import 'server-only';

import { WorkerEntrypoint } from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import * as Sentry from '@sentry/cloudflare';
import { z } from 'zod';

import {
  projectPublicationWorkflowError,
  PublicationWorkflowTerminalError,
} from '@daoyuan/publication/workflow/terminal-error';
import {
  createPublicationWorkflowOperations,
  PublicationWorkflowBoundaryError,
  PublicationWorkflowRetryError,
  PUBLICATION_WORKFLOW_STEP_MAX_RETRIES,
  type PublicationWorkflowOperationContext,
} from '@daoyuan/publication/workflow/operations';
import {
  getWorkshopPublicationWorkflowStepService,
  getWorkshopRegistryPublicationWorkflowStepService,
} from '@/platform/publication/workflow-step-service';
import {
  registerWorkshopObservability,
  workshopCloudflareSentryOptions,
} from '@/platform/providers/cloudflare/observability';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server';

const {
  buildPublicationArtifactOperation,
  commitRegistrySnapshotOperation,
  listUnverifiedPublicationAssetsOperation,
  prepareRegistryPublicationOperation,
  publishPublicationAssetOperation,
  recordPublicationExecutionFailureOperation,
  registerPublicationAttemptOperation,
  sealRegistrySnapshotOperation,
} = createPublicationWorkflowOperations({
  publication: getWorkshopPublicationWorkflowStepService,
  registryPublication: getWorkshopRegistryPublicationWorkflowStepService,
});

export type PublicationOperationResult =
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

const publicationStepOperations = Object.freeze({
  register_attempt: registerPublicationAttemptOperation,
  list_assets: listUnverifiedPublicationAssetsOperation,
  publish_asset: publishPublicationAssetOperation,
  build_artifact: buildPublicationArtifactOperation,
  prepare_registry: prepareRegistryPublicationOperation,
  seal_registry: sealRegistrySnapshotOperation,
  commit_registry: commitRegistrySnapshotOperation,
  record_failure: recordPublicationExecutionFailureOperation,
} satisfies Record<string, PublicationOperation>);

export type PublicationStepOperationName = keyof typeof publicationStepOperations;

export type PublicationWorkflowFailureIdentity = Readonly<{
  executionId: string;
  /** Release publication from the durable input; absent when that input is invalid. */
  workItemId?: string;
}>;

export type PublicationStepRequest = Readonly<{
  operation: PublicationStepOperationName;
  persisted: unknown;
  identity: PublicationWorkflowFailureIdentity;
  attempt: number;
}>;

/**
 * A step outcome crosses the RPC boundary as plain data: RPC does not keep
 * error classes, and the Workflow retry policy depends on them.
 */
const publicationStepResultSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('completed'), output: z.unknown() }),
  z.strictObject({
    status: z.literal('failed'),
    disposition: z.enum(['non_retryable', 'retry', 'error']),
    name: z.string(),
    message: z.string(),
    retryAfterMs: z.number().nonnegative().optional(),
    reported: z.boolean(),
  }),
]);

export type PublicationStepResult = z.infer<typeof publicationStepResultSchema>;

export const PUBLICATION_WORKFLOW_STEP_RETRIES = Object.freeze({
  limit: PUBLICATION_WORKFLOW_STEP_MAX_RETRIES,
  backoff: 'constant' as const,
  delay: ({ error }: Readonly<{ error: Error }>) => (
    error instanceof PublicationWorkflowRetryError
      ? error.retryAfterMs ?? 1_000
      : 1_000
  ),
});

export function reportPublicationWorkflowFailure(
  error: unknown,
  identity: PublicationWorkflowFailureIdentity,
  attempt?: number,
  alreadyReported = false,
): void {
  reportWorkshopFailure(error, {
    // A classified terminal outcome's original exception was already reported
    // at error level by the step attempt that observed it.
    ...(alreadyReported || error instanceof PublicationWorkflowTerminalError
      ? { level: 'warning' as const }
      : {}),
    boundary: 'workflow',
    subsystem: 'publication',
    operation: 'run_publication_workflow',
    executionId: identity.executionId,
    ...(identity.workItemId === undefined ? {} : { workItemId: identity.workItemId }),
    ...(attempt === undefined ? {} : { attempt }),
    errorProjection: projectPublicationWorkflowError(error),
  });
}

/** Runs one step attempt and reports its terminal failure with the original error. */
async function executePublicationStep(
  request: PublicationStepRequest,
): Promise<PublicationStepResult> {
  const { operation, persisted, identity, attempt } = request;
  try {
    return {
      status: 'completed',
      output: await publicationStepOperations[operation](persisted, {
        workflowRunId: identity.executionId,
        attempt,
      }),
    };
  } catch (error) {
    const nonRetryable = error instanceof PublicationWorkflowBoundaryError
      || error instanceof NonRetryableError;
    const stepError = error instanceof PublicationWorkflowBoundaryError
      ? Object.assign(new NonRetryableError(error.message), { cause: error })
      : error;
    const reported = nonRetryable || attempt > PUBLICATION_WORKFLOW_STEP_RETRIES.limit;
    if (reported) reportPublicationWorkflowFailure(stepError, identity, attempt);
    return {
      status: 'failed',
      disposition: nonRetryable
        ? 'non_retryable'
        : error instanceof PublicationWorkflowRetryError ? 'retry' : 'error',
      name: stepError instanceof Error ? stepError.name : 'Error',
      message: stepError instanceof Error ? stepError.message : String(stepError),
      ...(error instanceof PublicationWorkflowRetryError && error.retryAfterMs !== undefined
        ? { retryAfterMs: error.retryAfterMs }
        : {}),
      reported,
    };
  }
}

/**
 * Restores the step error the Workflow retry policy and run-level report expect.
 * An invalid result is a non-retryable boundary failure of this attempt.
 */
export function decodePublicationStepResult(
  persisted: unknown,
): Readonly<{ output: PublicationOperationResult } | { error: Error; reported: boolean }> {
  const decoded = publicationStepResultSchema.safeParse(persisted);
  if (!decoded.success) {
    return {
      error: Object.assign(
        new NonRetryableError('Publication Workflow step result is invalid'),
        { cause: decoded.error },
      ),
      reported: false,
    };
  }
  const result = decoded.data;
  // The orchestration decodes each output at its own durable boundary.
  if (result.status === 'completed') {
    return { output: result.output as PublicationOperationResult };
  }
  let error: Error;
  if (result.disposition === 'non_retryable') {
    error = new NonRetryableError(result.message);
  } else if (result.disposition === 'retry') {
    error = new PublicationWorkflowRetryError(result.message, result.retryAfterMs);
  } else {
    error = Object.assign(new Error(result.message), { name: result.name });
  }
  return { error, reported: result.reported };
}

class WorkshopPublicationStepEntrypointBase extends WorkerEntrypoint<CloudflareEnv> {
  /**
   * Each loopback call is a separate Worker invocation that Cloudflare
   * measures apart from the Workflow invocation, so step CPU is not counted
   * there. Custom RPC methods bypass Workers Caching.
   */
  async runStep(request: PublicationStepRequest): Promise<PublicationStepResult> {
    registerWorkshopObservability();
    return executePublicationStep(request);
  }
}

const InstrumentedWorkshopPublicationStepEntrypoint = Sentry.withSentry<
  CloudflareEnv,
  unknown,
  unknown,
  typeof WorkshopPublicationStepEntrypointBase
>(
  workshopCloudflareSentryOptions,
  WorkshopPublicationStepEntrypointBase,
);

export class WorkshopPublicationStepEntrypoint
  extends InstrumentedWorkshopPublicationStepEntrypoint {}
