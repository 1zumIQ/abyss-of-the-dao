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
  listUnverifiedPublicationAssetsOperation,
  prepareRegistryPublicationOperation,
  publishPublicationAssetOperation,
  recordPublicationExecutionFailureOperation,
  registerPublicationAttemptOperation,
} = createPublicationWorkflowOperations({
  publication: getWorkshopPublicationWorkflowStepService,
  registryPublication: getWorkshopRegistryPublicationWorkflowStepService,
});

const publicationStepOperations = Object.freeze({
  register_attempt: registerPublicationAttemptOperation,
  list_assets: listUnverifiedPublicationAssetsOperation,
  publish_asset: publishPublicationAssetOperation,
  build_artifact: buildPublicationArtifactOperation,
  prepare_registry: prepareRegistryPublicationOperation,
  record_failure: recordPublicationExecutionFailureOperation,
});

export type PublicationStepOperationName = keyof typeof publicationStepOperations;
type PublicationOperationResult = Awaited<
  ReturnType<(typeof publicationStepOperations)[PublicationStepOperationName]>
>;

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
  /** The Workflow step will not retry this attempt. */
  finalAttempt: boolean;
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
  }),
]);

export type PublicationStepResult = z.infer<typeof publicationStepResultSchema>;

/** The one retry budget of every publication step. */
export const PUBLICATION_WORKFLOW_STEP_RETRIES = Object.freeze({
  limit: 3,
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
): void {
  reportWorkshopFailure(error, {
    // A classified terminal outcome's original exception was already reported
    // at error level by the step attempt that observed it.
    ...(error instanceof PublicationWorkflowTerminalError ? { level: 'warning' as const } : {}),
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
  const { operation, persisted, identity, attempt, finalAttempt } = request;
  try {
    return {
      status: 'completed',
      output: await publicationStepOperations[operation](persisted, {
        executionId: identity.executionId,
        attempt,
        finalAttempt,
      }),
    };
  } catch (error) {
    const nonRetryable = error instanceof PublicationWorkflowBoundaryError
      || error instanceof NonRetryableError;
    const stepError = error instanceof PublicationWorkflowBoundaryError
      ? Object.assign(new NonRetryableError(error.message), { cause: error })
      : error;
    if (nonRetryable || finalAttempt) reportPublicationWorkflowFailure(stepError, identity, attempt);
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
    };
  }
}

/**
 * Restores the step error the Workflow retry policy expects. An invalid result
 * throws a non-retryable boundary failure of this attempt.
 */
export function decodePublicationStepResult(
  persisted: unknown,
): Readonly<{ output: PublicationOperationResult } | { error: Error }> {
  const decoded = publicationStepResultSchema.safeParse(persisted);
  if (!decoded.success) {
    throw Object.assign(
      new NonRetryableError('Publication Workflow step result is invalid'),
      { cause: decoded.error },
    );
  }
  const result = decoded.data;
  // WorkflowStep.do requires a serializable type. Orchestration validates
  // the specific output envelope after that step returns or replays.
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
  return { error };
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
