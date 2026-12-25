import 'server-only';

import { WorkerEntrypoint } from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import * as Effect from 'effect/Effect';
import * as z from 'zod';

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
import { failureCauses } from '@daoyuan/monitoring/failure-facts';
import { claimFailureRecord, isFailureRecorded, recordedFailureId } from '@daoyuan/monitoring/recorded-failures';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import { nonRetryableFailure, workflowRejection } from './workflow-rejection';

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
    /** The record this attempt wrote for its failure, which the Workflow must not repeat. */
    failureId: z.string().optional(),
  }),
]);

export type PublicationStepResult = z.infer<typeof publicationStepResultSchema>;

export function reportPublicationWorkflowFailure(
  error: unknown,
  identity: PublicationWorkflowFailureIdentity,
  attempt?: number,
  terminal = true,
): void {
  reportWorkshopFailure(error, {
    // A classified terminal outcome's original exception was already reported
    // at error level by the step attempt that observed it.
    level: !terminal || error instanceof PublicationWorkflowTerminalError ? 'warning' : 'error',
    terminal,
    boundary: 'workflow',
    subsystem: 'publication',
    operation: 'run_publication_workflow',
    executionId: identity.executionId,
    ...(identity.workItemId === undefined ? {} : { workItemId: identity.workItemId }),
    ...(attempt === undefined ? {} : { attempt }),
    errorProjection: projectPublicationWorkflowError(error),
  });
  // The error-level record of this failure is its step's, so no wrapper raises this warning to a second one.
  const failureId = error instanceof PublicationWorkflowTerminalError ? recordedFailureId(error) : null;
  if (failureId !== null) claimFailureRecord(error, failureId, 'error');
}

/**
 * Runs one step attempt and reports its failure with the original error, unless
 * the operation already did. The Workflow receives the record's ID with it.
 */
function executePublicationStep(
  request: PublicationStepRequest,
): Promise<PublicationStepResult> {
  const { operation, persisted, identity, attempt, finalAttempt } = request;
  return runPromise(portStep((): Promise<PublicationOperationResult> => publicationStepOperations[operation](persisted, {
    ...identity,
    attempt,
    finalAttempt,
  })).pipe(Effect.match({
    onSuccess: (output): PublicationStepResult => ({ status: 'completed', output }),
    onFailure: (error): PublicationStepResult => {
      const nonRetryable = error instanceof PublicationWorkflowBoundaryError
        || error instanceof NonRetryableError;
      const stepError = error instanceof PublicationWorkflowBoundaryError
        ? nonRetryableFailure(error)
        : error;
      const terminal = nonRetryable || finalAttempt;
      if (!isFailureRecorded(stepError, terminal ? 'error' : 'warning')) {
        reportPublicationWorkflowFailure(stepError, identity, attempt, terminal);
      }
      const failureId = failureCauses(stepError).map(recordedFailureId).find((id) => id !== null);
      return {
        status: 'failed',
        disposition: nonRetryable
          ? 'non_retryable'
          : error instanceof PublicationWorkflowRetryError ? 'retry' : 'error',
        name: stepError instanceof Error ? stepError.name : 'Error',
        message: stepError instanceof Error ? stepError.message : String(stepError),
        ...(failureId === undefined || failureId === null ? {} : { failureId }),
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
  finalAttempt: boolean,
): Readonly<{ output: PublicationOperationResult } | { error: Error }> {
  const decoded = publicationStepResultSchema.safeParse(persisted);
  if (!decoded.success) {
    throw workflowRejection(
      'PublicationWorkflowRejected',
      'step_output_invalid',
      'Publication Workflow step result is invalid',
      decoded.error,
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
  if (result.failureId !== undefined) {
    // The level its step recorded it at: a later failure of the run still
    // supersedes the warning of an attempt that was repeated.
    claimFailureRecord(error, result.failureId, result.disposition === 'non_retryable' || finalAttempt ? 'error' : 'warning');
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
