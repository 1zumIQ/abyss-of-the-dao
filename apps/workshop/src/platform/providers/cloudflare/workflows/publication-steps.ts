import 'server-only';

import { WorkerEntrypoint } from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import * as Effect from 'effect/Effect';
import { z } from 'zod';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  projectPublicationWorkflowError,
  PublicationWorkflowTerminalError,
} from '@daoyuan/publication/workflow/terminal-error';
import {
  createPublicationWorkflowOperations,
  PublicationWorkflowBoundaryError,
  PublicationWorkflowRetryError,
  type PublicationWorkflowOperationName,
} from '@daoyuan/publication/workflow/operations';
import {
  getWorkshopPublicationWorkflowStepService,
  getWorkshopRegistryPublicationWorkflowStepService,
} from '@/platform/publication/workflow-step-service';
import { workshopEntrypoint } from '@/platform/providers/cloudflare/observed-entry';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

const publicationStepOperations = createPublicationWorkflowOperations({
  publication: getWorkshopPublicationWorkflowStepService,
  registryPublication: getWorkshopRegistryPublicationWorkflowStepService,
});

type PublicationOperationResult = Awaited<
  ReturnType<(typeof publicationStepOperations)[PublicationWorkflowOperationName]>
>;

export type PublicationWorkflowFailureIdentity = Readonly<{
  executionId: string;
  /** Release publication from the durable input; absent when that input is invalid. */
  workItemId?: string;
}>;

export type PublicationStepRequest = Readonly<{
  operation: PublicationWorkflowOperationName;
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
function executePublicationStep(
  request: PublicationStepRequest,
): Promise<PublicationStepResult> {
  const { operation, persisted, identity, attempt, finalAttempt } = request;
  return runPromise(portStep((): Promise<PublicationOperationResult> => publicationStepOperations[operation](persisted, {
    executionId: identity.executionId,
    attempt,
    finalAttempt,
  })).pipe(Effect.match({
    onSuccess: (output): PublicationStepResult => ({ status: 'completed', output }),
    onFailure: (error): PublicationStepResult => {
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
    },
  })));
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
  runStep(request: PublicationStepRequest): Promise<PublicationStepResult> {
    return executePublicationStep(request);
  }
}

/** Validated by the step itself; the start record takes only bounded labels. */
function publicationStepIdentity([request]: readonly unknown[]) {
  const { operation, identity, attempt } = (
    typeof request === 'object' && request !== null ? request : {}
  ) as Partial<PublicationStepRequest>;
  return {
    operation: typeof operation === 'string' ? operation : 'publication_step',
    ...(identity?.executionId === undefined ? {} : { executionId: identity.executionId }),
    ...(identity?.workItemId === undefined ? {} : { workItemId: identity.workItemId }),
    ...(typeof attempt === 'number' ? { attempt } : {}),
  };
}

/** Each step call is an announced invocation of its own, named after the step's operation. */
export const WorkshopPublicationStepEntrypoint = workshopEntrypoint(WorkshopPublicationStepEntrypointBase, {
  label: 'publication_step',
  subsystem: 'publication',
  announce: ['runStep'],
  identify: { runStep: publicationStepIdentity },
});
export type WorkshopPublicationStepEntrypoint = WorkshopPublicationStepEntrypointBase;
